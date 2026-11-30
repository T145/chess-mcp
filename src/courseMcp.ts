import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import type { CourseRoutes } from './courses/store.js';
import { analyzePosition, type PositionEngine } from './courses/analysis.js';
import { resolveOpening, searchOpenings } from './courses/catalog.js';
import { courseWarnings } from './courses/validate.js';
import { UserError } from './errors.js';
import type { Course, PublicCourse } from './shared/course.js';
import { formatSanLine, openingSide, type OpeningLine } from './shared/openings.js';
import { firstNonEmpty } from './shared/text.js';
import { VERSION } from './version.js';

/** The sub-set of OpeningService this server needs (easy to fake in tests). */
export interface OpeningCatalogSource {
  catalog(): OpeningLine[] | null;
}

const COURSE_ID = z.string().min(1).describe('Course id, for example "3f9c2a1b".');
const AUTHOR_TOKEN = z
  .string()
  .min(1)
  .describe('Author token returned by create_course. Required to modify the course.');

const stepSchema = z.object({
  ply: z.number().int().min(1).describe('1-based ply of the position to ask about.'),
  prompt: z.string().min(1).describe('What the learner should do here.'),
  hint: z.string().optional(),
  explanation: z.string().optional().describe('Feedback shown after the correct move.'),
  expected: z
    .array(z.string())
    .optional()
    .describe('Accepted SAN moves. Defaults to the lesson mainline move at this ply.')
});

const variationSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  fromPly: z.number().int().min(0).describe('0 = lesson start; otherwise the ply to branch from.'),
  moves: z.array(z.string()).min(1).describe('SAN moves for the variation.'),
  comment: z.string().optional(),
  side: z
    .enum(['white', 'black'])
    .optional()
    .describe('Optional perspective override, e.g. a White side line in a Black course.')
});

const lessonSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  intro: z.string().optional(),
  history: z.string().optional().describe('Historical context shown in the History tab.'),
  startFen: z.string().min(1).describe('Start position; use the standard start FEN for theory.'),
  moves: z.array(z.string()).min(1).describe('Mainline SAN moves.'),
  steps: z.array(stepSchema).describe('Prompts attached to mainline plies.'),
  variations: z.array(variationSchema).optional(),
  side: z
    .enum(['white', 'black'])
    .optional()
    .describe('Optional perspective override for this lesson; defaults to the course side.')
});

const quizSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('move'),
    id: z.string().min(1),
    prompt: z.string().min(1),
    fen: z.string().min(1),
    accepted: z.array(z.string()).min(1).describe('Accepted SAN moves in that position.'),
    explanation: z.string().optional().describe('Shown after a correct answer.'),
    wrongFeedback: z
      .string()
      .optional()
      .describe('Fallback shown after an incorrect move, when feedbackByMove has no entry.'),
    feedbackByMove: z
      .record(z.string(), z.string())
      .optional()
      .describe(
        'Feedback keyed by the SAN move the learner tried. Preferred over wrongFeedback: ' +
          'any legal move can be played, so explain the likely tries by name.'
      ),
    lessonId: z.string().optional()
  }),
  z.object({
    kind: z.literal('choice'),
    id: z.string().min(1),
    prompt: z.string().min(1),
    options: z
      .array(
        z.object({
          id: z.string().min(1),
          text: z.string().min(1),
          feedback: z
            .string()
            .optional()
            .describe('Shown when the learner picks this option (usually a wrong one).')
        })
      )
      .min(2)
      .max(8),
    answerId: z.string().min(1),
    explanation: z.string().optional().describe('Shown after a correct answer.'),
    wrongFeedback: z
      .string()
      .optional()
      .describe('Fallback feedback for a wrong option that has no feedback of its own.'),
    lessonId: z.string().optional()
  })
]);

function describeOpening(line: Readonly<OpeningLine>): string {
  const side = openingSide(line.name, line.moves);
  return `${line.name} (${line.eco}) — ${formatSanLine(line.moves)} · learn as ${side}`;
}

function lessonLine(lesson: Readonly<Course['lessons'][number]>): string {
  const variations = lesson.variations?.length ?? 0;
  return (
    `${lesson.id}: ${lesson.title} — ${lesson.moves.length} plies, ` +
    `${lesson.steps.length} steps, ${variations} variations` +
    (lesson.side ? `, learned as ${lesson.side}` : '')
  );
}

function quizLine(quiz: Course['quizzes'][number]): string {
  const answer =
    quiz.kind === 'move' ? quiz.accepted.join('/') : `option ${quiz.answerId}`;
  return `${quiz.id} (${quiz.kind}): ${quiz.prompt} → ${answer}`;
}

export function formatCourseSummary(course: PublicCourse): string {
  const lines = [
    `Course ${course.id} — ${course.title}`,
    `Status: ${course.status} · Learner plays ${course.side} · Author: ${course.author.name} (${course.author.kind})`,
    course.opening
      ? `Opening: ${course.opening.name} (${course.opening.eco})`
      : 'Opening: none (free-form course)'
  ];

  if (course.opening) lines.push(`Line: ${formatSanLine(course.opening.moves)}`);
  if (course.description) lines.push('', course.description);

  lines.push(
    '',
    course.lessons.length === 0
      ? 'Lessons: none yet.'
      : `Lessons (${course.lessons.length}):\n${course.lessons.map(lessonLine).join('\n')}`,
    '',
    course.quizzes.length === 0
      ? 'Quizzes: none yet.'
      : `Quizzes (${course.quizzes.length}):\n${course.quizzes.map(quizLine).join('\n')}`
  );

  return lines.join('\n');
}

function requireCatalog(openings: OpeningCatalogSource | null): OpeningLine[] {
  const catalog = openings?.catalog() ?? null;
  if (!catalog || catalog.length === 0) {
    throw new UserError(
      'The opening catalog is not ready yet. Wait for the server to finish downloading the ' +
        'opening dataset, then try again.'
    );
  }
  return catalog;
}

/**
 * The course-authoring MCP server. It is mounted on its own path (`/mcp/courses`)
 * so a client configured for playing (`/mcp`) never discovers course tools and
 * cannot consult local lesson material mid-game.
 */
export function createCourseMcpServer(
  courses: CourseRoutes,
  openings: OpeningCatalogSource | null = null,
  engine: PositionEngine | null = null
): McpServer {
  const server = new McpServer({
    name: 'chess-mcp-courses',
    version: VERSION
  });

  server.registerTool(
    'list_openings',
    {
      title: 'Search the opening catalog',
      description:
        'Course authoring only. Search the downloaded opening dataset by ECO code or name. ' +
        'Returns the named line (SAN moves) so a course can be seeded from real theory. ' +
        'This server has no game-playing tools.',
      inputSchema: z.object({
        query: z
          .string()
          .optional()
          .describe('ECO code (e.g. "B90") or part of an opening name (e.g. "Najdorf").'),
        limit: z.number().int().min(1).max(100).default(25)
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ query, limit }) => {
      const catalog = requireCatalog(openings);
      const matches = searchOpenings(catalog, query, limit);

      const text =
        matches.length === 0
          ? `No openings matched "${query ?? ''}". Try a broader name or an ECO code.`
          : matches.map((match) => describeOpening(match)).join('\n');
      return { content: [{ type: 'text', text }] };
    }
  );

  server.registerTool(
    'get_opening_line',
    {
      title: 'Get one opening line',
      description:
        'Course authoring only. Resolve an ECO code or opening name to its SAN move line.',
      inputSchema: z.object({
        opening: z.string().min(1).describe('ECO code or opening name.')
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ opening }) => {
      const line = resolveOpening(requireCatalog(openings), opening);
      return {
        content: [
          {
            type: 'text',
            text: [
              `${line.name} (${line.eco})`,
              formatSanLine(line.moves),
              '',
              `Moves (${line.moves.length} plies): ${line.moves.join(' ')}`,
              `Main perspective: ${openingSide(line.name, line.moves)}`
            ].join('\n')
          }
        ]
      };
    }
  );

  server.registerTool(
    'analyze_position',
    {
      title: 'Analyse a position',
      description:
        'Course authoring only. Run Stockfish on a FEN (optionally after a SAN continuation) and ' +
        'return the evaluation, the best move in SAN, and the principal variation. Read-only: it ' +
        'cannot move pieces in a live game. Use it to check what a move was worth before writing ' +
        'a step explanation, a variation comment, or quiz feedback.',
      inputSchema: z.object({
        fen: z.string().min(1).describe('Position to analyse, as a FEN.'),
        moves: z
          .array(z.string())
          .max(20)
          .optional()
          .describe(
            'Optional algebraic (SAN) moves to play from that FEN before analysing, e.g. ["Ngf6"].'
          ),
        depth: z
          .number()
          .int()
          .min(6)
          .max(24)
          .optional()
          .describe("Search depth; defaults to the server's configured depth (14)."),
        multipv: z
          .number()
          .int()
          .min(1)
          .max(3)
          .optional()
          .describe('How many candidate lines to return (default 1).'),
        wait_seconds: z
          .number()
          .int()
          .min(1)
          .max(120)
          .optional()
          .describe('How long to wait for Stockfish to finish installing (default 20).')
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    async ({ fen, moves, depth, multipv, wait_seconds }) => {
      if (!engine) {
        throw new UserError(
          'Stockfish is not enabled on this server, so analyze_position is unavailable. ' +
            'Start the server with engine downloads enabled or pass --engine <path>.'
        );
      }
      const text = await analyzePosition(engine, {
        fen,
        ...(moves === undefined ? {} : { moves }),
        ...(depth === undefined ? {} : { depth }),
        ...(multipv === undefined ? {} : { multipv }),
        ...(wait_seconds === undefined ? {} : { waitSeconds: wait_seconds })
      });
      return { content: [{ type: 'text', text }] };
    }
  );

  server.registerTool(
    'create_course',
    {
      title: 'Create an opening course',
      description:
        'Course authoring only. Create a draft course for a learner, optionally seeded from an ' +
        'opening in the downloaded catalog. Returns a course id and an author token. ' +
        'Then add_lesson, add_quiz, and publish_course.',
      inputSchema: z.object({
        opening: z
          .string()
          .optional()
          .describe('ECO code or opening name. Omit for a free-form course.'),
        side: z
          .enum(['white', 'black'])
          .optional()
          .describe(
            "The colour the learner plays by default. Defaults to the opening's main " +
              'perspective (e.g. Black for the Caro-Kann), or White for a free-form course.'
          ),
        title: z.string().min(1).max(120).optional(),
        description: z.string().max(4_000).optional(),
        history: z
          .string()
          .max(4_000)
          .optional()
          .describe('Course-level historical context for the History tab.'),
        name: z.string().min(1).max(40).default('LLM').describe('Display name for the author.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ opening, side, title, description, history, name }) => {
      const line = opening ? resolveOpening(requireCatalog(openings), opening) : null;
      const resolvedSide = side ?? (line ? openingSide(line.name, line.moves) : 'white');
      const created = courses.create({
        title:
          title === undefined
            ? firstNonEmpty('Untitled', line?.name)
            : firstNonEmpty('Untitled', title.trim()),
        side: resolvedSide,
        opening: line ? { eco: line.eco, name: line.name, moves: line.moves } : null,
        authorKind: 'llm',
        authorName: name,
        ...(description ? { description } : {}),
        ...(history ? { history } : {})
      });

      return {
        content: [
          {
            type: 'text',
            text: [
              `Created course ${created.course.id}.`,
              line ? `Opening: ${line.name} (${line.eco})` : 'Opening: none',
              `Learner plays ${created.course.side}.`,
              '',
              `Author token: ${created.token}`,
              'Keep this token: add_lesson, add_quiz, and publish_course require it.',
              '',
              'Next: add_lesson with a mainline, prompts, and optional variations; add_quiz; ' +
                'then publish_course.',
              '',
              'Course authoring only — this server exposes no game or board tools.'
            ].join('\n')
          }
        ]
      };
    }
  );

  server.registerTool(
    'list_courses',
    {
      title: 'List courses',
      description: 'Course authoring only. List saved courses with status, opening, and counts.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    () => {
      const all = courses.list();
      const text =
        all.length === 0
          ? 'No courses yet. Use create_course to start one.'
          : all
              .map(
                (course) =>
                  `${course.id} — ${course.title} [${course.status}] · learner ${course.side}` +
                  ` · ${course.lessons.length} lessons · ${course.quizzes.length} quizzes` +
                  (course.opening ? ` · ${course.opening.name} (${course.opening.eco})` : '')
              )
              .join('\n');
      return { content: [{ type: 'text', text }] };
    }
  );

  server.registerTool(
    'get_course',
    {
      title: 'Get a course',
      description:
        'Course authoring only. Read a course summary plus its full JSON (lessons, steps, ' +
        'variations, quizzes) so the author can check or extend it.',
      inputSchema: z.object({ course_id: COURSE_ID }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ course_id }) => {
      const course = courses.get(course_id);
      return {
        content: [
          {
            type: 'text',
            text: `${formatCourseSummary(course)}\n\nJSON:\n${JSON.stringify(course, null, 2)}`
          }
        ]
      };
    }
  );

  server.registerTool(
    'add_lesson',
    {
      title: 'Add a lesson',
      description:
        'Course authoring only. Append one lesson to a draft course. Every move is validated with ' +
        'chess.js: `moves` is the mainline SAN line, `startFen` its start position, `steps` attach ' +
        'prompts to plies, and `variations` are optional branches. Requires the author token.',
      inputSchema: z.object({
        course_id: COURSE_ID,
        author_token: AUTHOR_TOKEN,
        lesson: lessonSchema
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ course_id, author_token, lesson }) => {
      const added = courses.addLesson(course_id, author_token, lesson);
      return {
        content: [
          {
            type: 'text',
            text: [
              `Added lesson ${added.lesson.id} (${added.lesson.moves.length} plies, ` +
                `${added.lesson.steps.length} steps).`,
              `Course now has ${added.course.lessons.length} lessons.`,
              '',
              formatCourseSummary(added.course)
            ].join('\n')
          }
        ]
      };
    }
  );

  server.registerTool(
    'add_quiz',
    {
      title: 'Add a quiz question',
      description:
        'Course authoring only. Append a quiz item. `move` quizzes are graded against accepted ' +
        'SAN moves in a FEN; `choice` quizzes have 2–8 options and one answerId. Set ' +
        '`wrongFeedback` (and each wrong option\'s `feedback`) to explain incorrect answers. ' +
        'Requires the author token.',
      inputSchema: z.object({
        course_id: COURSE_ID,
        author_token: AUTHOR_TOKEN,
        quiz: quizSchema
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ course_id, author_token, quiz }) => {
      const added = courses.addQuiz(course_id, author_token, quiz);
      return {
        content: [
          {
            type: 'text',
            text: [
              `Added ${added.quiz.kind} quiz ${added.quiz.id}.`,
              `Course now has ${added.course.quizzes.length} quizzes.`,
              '',
              formatCourseSummary(added.course)
            ].join('\n')
          }
        ]
      };
    }
  );

  server.registerTool(
    'update_quiz',
    {
      title: 'Update a quiz question',
      description:
        'Course authoring only. Replace an existing quiz item that has the same id, so a ' +
        'published question can be repaired (for example by adding `feedbackByMove` for a ' +
        'move a learner actually tried). Requires the author token.',
      inputSchema: z.object({
        course_id: COURSE_ID,
        author_token: AUTHOR_TOKEN,
        quiz: quizSchema
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    ({ course_id, author_token, quiz }) => {
      const updated = courses.updateQuiz(course_id, author_token, quiz);
      return {
        content: [
          {
            type: 'text',
            text: [
              `Updated ${updated.quiz.kind} quiz ${updated.quiz.id}.`,
              '',
              formatCourseSummary(updated.course)
            ].join('\n')
          }
        ]
      };
    }
  );

  server.registerTool(
    'publish_course',
    {
      title: 'Publish a course',
      description:
        'Course authoring only. Mark a course ready for learners. Requires at least one lesson ' +
        'and the author token.',
      inputSchema: z.object({ course_id: COURSE_ID, author_token: AUTHOR_TOKEN }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    ({ course_id, author_token }) => {
      const course = courses.publish(course_id, author_token);
      return {
        content: [
          {
            type: 'text',
            text: ['Course published.', '', formatCourseSummary(course)].join('\n')
          }
        ]
      };
    }
  );

  server.registerTool(
    'set_course_history',
    {
      title: 'Set course history',
      description:
        'Course authoring only. Replace the course-level historical context shown in the History ' +
        'tab. Lesson-level history is provided when the lesson is added. Requires the author token.',
      inputSchema: z.object({
        course_id: COURSE_ID,
        author_token: AUTHOR_TOKEN,
        history: z.string().min(1).max(4_000)
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    ({ course_id, author_token, history }) => {
      const course = courses.setHistory(course_id, author_token, history);
      return {
        content: [
          {
            type: 'text',
            text: ['Course history updated.', '', formatCourseSummary(course)].join('\n')
          }
        ]
      };
    }
  );

  server.registerTool(
    'validate_course',
    {
      title: 'Check a course for gaps',
      description:
        'Course authoring only. Returns non-fatal warnings (missing lessons, quizzes without ' +
        'explanations, lesson steps asking about the opponent’s move, custom start positions). ' +
        'Illegal moves are already rejected by add_lesson/add_quiz.',
      inputSchema: z.object({ course_id: COURSE_ID }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ course_id }) => {
      const course = courses.get(course_id);
      const warnings = courseWarnings(course);
      const text =
        warnings.length === 0
          ? 'No warnings. The course is structurally complete.'
          : warnings.map((warning) => `- ${warning}`).join('\n');
      return { content: [{ type: 'text', text }] };
    }
  );

  return server;
}
