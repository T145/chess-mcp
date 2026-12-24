import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { textResult } from '../../../mcp/result.js';
import type { Lesson } from '../../../shared/course.js';
import { assertNever } from '../../../shared/guards.js';
import { openingSide } from '../../../shared/openings.js';
import { firstNonEmpty } from '../../../shared/text.js';
import { videoSourceLabel } from '../../../shared/video.js';
import { resolveOpening } from '../../catalog.js';
import { courseWarnings } from '../../validate.js';
import { requireCatalog } from '../catalog.js';
import type { CourseMcpContext } from '../context.js';
import { formatCourseSummary } from '../format.js';
import { AUTHOR_TOKEN, COURSE_ID, chapterSchema, lessonSchema, quizSchema } from '../schemas.js';

function lessonSummary(lesson: Readonly<Lesson>): string {
  switch (lesson.kind) {
    case 'informational':
      return `${lesson.citations.length} citations`;
    case 'practice':
      return 'practice set';
    case 'video':
      return `video, ${videoSourceLabel(lesson.provider, lesson.channel)}`;
    case 'interactive':
      return `${lesson.moves.length} plies, ${lesson.steps.length} steps`;
    default:
      return assertNever(lesson);
  }
}

/** Course authoring tools: chapter, lesson, quiz, and publication management. */
export function registerCourseTools(server: McpServer, ctx: Readonly<CourseMcpContext>): void {
  const { courses, openings } = ctx;

  server.registerTool(
    'create_course',
    {
      title: 'Create an opening course',
      description:
        'Course authoring only. Create a draft course for a learner, optionally seeded from an ' +
        'opening in the downloaded catalog. Returns a course id and an author token. ' +
        'A course seeded from an opening starts with an empty "history" chapter. ' +
        'Then add_chapter, add_lesson, add_quiz, and publish_course.',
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
        name: z.string().min(1).max(40).default('LLM').describe('Display name for the author.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ opening, side, title, description, name }) => {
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
        ...(description ? { description } : {})
      });

      const seededChapter = created.course.chapters[0];
      return textResult(
        [
          `Created course ${created.course.id}.`,
          line ? `Opening: ${line.name} (${line.eco})` : 'Opening: none',
          `Learner plays ${created.course.side}.`,
          ...(seededChapter
            ? [`Starts with chapter: ${seededChapter.id} (${seededChapter.title}).`]
            : []),
          '',
          `Author token: ${created.token}`,
          'Keep this token: add_chapter, add_lesson, add_quiz, and publish_course require it.',
          '',
          'Next: fill the history chapter with informational lessons, add chapters with ' +
            'add_chapter, add lessons and quizzes, then publish_course.',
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
      return textResult(
        `${formatCourseSummary(course)}\n\nJSON:\n${JSON.stringify(course, null, 2)}`
      );
    }
  );

  server.registerTool(
    'add_chapter',
    {
      title: 'Add a chapter',
      description:
        'Course authoring only. Append a chapter divider to the course overview. Lessons name ' +
        'their chapter with `chapter`; a chapter test lists quiz ids (quizzes without a ' +
        '`lessonId`) and unlocks once the chapter lessons are complete. Requires the author token.',
      inputSchema: z.object({
        course_id: COURSE_ID,
        author_token: AUTHOR_TOKEN,
        chapter: chapterSchema
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ course_id, author_token, chapter }) => {
      const added = courses.addChapter(course_id, author_token, chapter);
      return textResult(
        [
          `Added chapter ${added.chapter.id}: ${added.chapter.title}.`,
          `Course now has ${added.course.chapters.length} chapters.`,
          '',
          formatCourseSummary(added.course)
        ].join('\n')
      );
    }
  );

  server.registerTool(
    'update_chapter',
    {
      title: 'Update a chapter',
      description:
        'Course authoring only. Replace a chapter that already exists (same id) without moving ' +
        'it — typically to attach its test with `testQuizzes` once those quiz questions exist. ' +
        'Requires the author token.',
      inputSchema: z.object({
        course_id: COURSE_ID,
        author_token: AUTHOR_TOKEN,
        chapter: chapterSchema
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    ({ course_id, author_token, chapter }) => {
      const updated = courses.updateChapter(course_id, author_token, chapter);
      return textResult(
        [
          `Updated chapter ${updated.chapter.id}: ${updated.chapter.title}.`,
          `Course has ${updated.course.chapters.length} chapters — replaced in place.`,
          '',
          formatCourseSummary(updated.course)
        ].join('\n')
      );
    }
  );

  server.registerTool(
    'add_lesson',
    {
      title: 'Add a lesson',
      description:
        'Course authoring only. Append one lesson to a draft course, optionally inside a ' +
        'chapter (`chapter`). An `interactive` lesson is practised on the board: `moves` is the ' +
        'mainline SAN line, `startFen` its start position, `steps` attach prompts to plies, and ' +
        '`variations` are optional branches. An `informational` lesson is reading material: ' +
        '`body` plus at least one external `citations` entry — academic references (author, ' +
        'year, full reference in the title) whose `url` opens the source itself (DOI, Open ' +
        'Library, Google Books, chessgames.com), with an Internet Archive copy for a paywalled ' +
        'or blocked page — and an optional `anchor` line its ' +
        'move mentions replay against. A `practice` lesson is a set of questions: attach them ' +
        'with add_quiz and `lessonId`, and it completes when every one is answered correctly. A ' +
        '`video` lesson embeds a YouTube video or a Twitch/Kick channel or VOD from `provider`, ' +
        '`url`, and `channel` (the publisher name shown with the platform, e.g. "YouTube · ' +
        'Chess School"); title it with the video\'s own title, not a "Video:" prefix. Every move ' +
        'is validated with chess.js. Requires the author token.',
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
          `Added lesson ${added.lesson.id} (${lessonSummary(added.lesson)}).`,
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
          `Updated lesson ${updated.lesson.id} (${lessonSummary(updated.lesson)}).`,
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
        'SAN moves in a FEN; `choice` quizzes have 2–8 options and one answerId — the app ' +
        'shuffles the options on every viewing and until the question is answered correctly, so ' +
        'keep every option a similar length and shape and never rely on its position. Give ' +
        '`lessonId` to end a lesson with a quiz that may test recall or understanding (Bloom ' +
        'taxonomy 1–2), or omit it for a course-test question that applies the idea (Bloom ' +
        'taxonomy 3). Set `wrongFeedback` (and each wrong option’s `feedback`) to explain why ' +
        'an incorrect answer is wrong; they must never name or describe the correct answer. ' +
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
        'move a learner actually tried). Choice options are shuffled when shown, so keep them ' +
        'a similar length and never rely on their position; a lesson quiz (`lessonId`) may ' +
        'test recall or understanding (Bloom 1–2), a course-test question should apply the ' +
        'idea (Bloom 3). Requires the author token.',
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
    'validate_course',
    {
      title: 'Check a course for gaps',
      description:
        'Course authoring only. Returns non-fatal warnings (missing lessons, chapters without ' +
        'lessons or tests, lessons outside a chapter, practice lessons without questions, video ' +
        'lessons without a channel, quizzes without explanations, lesson steps asking about the ' +
        'opponent’s move, custom start positions). Illegal moves are already rejected by ' +
        'add_lesson/add_quiz, readings without citations by add_lesson, and video URLs that do ' +
        'not match their provider.',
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
