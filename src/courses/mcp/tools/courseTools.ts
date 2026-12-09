import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { textResult } from '../../../mcp/result.js';
import { openingSide } from '../../../shared/openings.js';
import { firstNonEmpty } from '../../../shared/text.js';
import { resolveOpening } from '../../catalog.js';
import { courseWarnings } from '../../validate.js';
import { requireCatalog } from '../catalog.js';
import type { CourseMcpContext } from '../context.js';
import { formatCourseSummary } from '../format.js';
import { AUTHOR_TOKEN, COURSE_ID, lessonSchema, quizSchema } from '../schemas.js';

/** Course authoring tools: create/list/get/lesson/quiz/publish/history/validate. */
export function registerCourseTools(server: McpServer, ctx: Readonly<CourseMcpContext>): void {
  const { courses, openings } = ctx;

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

      return textResult(
        [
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
      );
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
      return textResult(text);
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
      return textResult(`${formatCourseSummary(course)}\n\nJSON:\n${JSON.stringify(course, null, 2)}`);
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
      return textResult(
        [
          `Added lesson ${added.lesson.id} (${added.lesson.moves.length} plies, ` +
            `${added.lesson.steps.length} steps).`,
          `Course now has ${added.course.lessons.length} lessons.`,
          '',
          formatCourseSummary(added.course)
        ].join('\n')
      );
    }
  );

  server.registerTool(
    'update_lesson',
    {
      title: 'Update a lesson',
      description:
        'Course authoring only. Replace a lesson that already exists (same id) so a lesson can ' +
        'be repaired in place after a learner reaches it — a wrong step explanation, a corrected ' +
        'variation, a fixed FEN. `add_lesson` only appends; this keeps the lesson where it is, ' +
        'which also keeps every quiz that points at it with `lessonId`. The whole lesson is ' +
        'replaced and re-validated, so send the complete lesson, not a patch. Requires the ' +
        'author token.',
      inputSchema: z.object({
        course_id: COURSE_ID,
        author_token: AUTHOR_TOKEN,
        lesson: lessonSchema
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    ({ course_id, author_token, lesson }) => {
      const updated = courses.updateLesson(course_id, author_token, lesson);
      return textResult(
        [
          `Updated lesson ${updated.lesson.id} (${updated.lesson.moves.length} plies, ` +
            `${updated.lesson.steps.length} steps).`,
          `Course has ${updated.course.lessons.length} lessons — replaced in place.`,
          '',
          formatCourseSummary(updated.course)
        ].join('\n')
      );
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
      return textResult(
        [
          `Added ${added.quiz.kind} quiz ${added.quiz.id}.`,
          `Course now has ${added.course.quizzes.length} quizzes.`,
          '',
          formatCourseSummary(added.course)
        ].join('\n')
      );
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
      return textResult(
        [
          `Updated ${updated.quiz.kind} quiz ${updated.quiz.id}.`,
          '',
          formatCourseSummary(updated.course)
        ].join('\n')
      );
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
      return textResult(['Course published.', '', formatCourseSummary(course)].join('\n'));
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
      return textResult(
        ['Course history updated.', '', formatCourseSummary(course)].join('\n')
      );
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
      return textResult(text);
    }
  );
}
