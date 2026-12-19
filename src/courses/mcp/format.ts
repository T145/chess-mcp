import type { Chapter, Lesson, PublicCourse, QuizItem } from '../../shared/course.js';
import { assertNever } from '../../shared/guards.js';
import { formatSanLine, openingSide, type OpeningLine } from '../../shared/openings.js';
import { videoSourceLabel } from '../../shared/video.js';

/** One-line description of a catalog opening, including the colour to learn it as. */
export function describeOpening(line: Readonly<OpeningLine>): string {
  const side = openingSide(line.name, line.moves);
  return `${line.name} (${line.eco}) — ${formatSanLine(line.moves)} · learn as ${side}`;
}

function lessonLine(lesson: Readonly<Lesson>, course: Readonly<PublicCourse>): string {
  const chapter = lesson.chapter ? ` [chapter ${lesson.chapter}]` : '';
  switch (lesson.kind) {
    case 'informational':
      return (
        `${lesson.id}: ${lesson.title} — informational, ${lesson.citations.length} citations` +
        `${lesson.anchor ? ', own line' : ''}${chapter}`
      );
    case 'practice': {
      const questions = course.quizzes.filter((quiz) => quiz.lessonId === lesson.id).length;
      return `${lesson.id}: ${lesson.title} — practice, ${questions} questions${chapter}`;
    }
    case 'video':
      return `${lesson.id}: ${lesson.title} — video, ${videoSourceLabel(lesson.provider, lesson.channel)}${chapter}`;
    case 'interactive': {
      const variations = lesson.variations?.length ?? 0;
      return (
        `${lesson.id}: ${lesson.title} — ${lesson.moves.length} plies, ` +
        `${lesson.steps.length} steps, ${variations} variations` +
        (lesson.side ? `, learned as ${lesson.side}` : '') +
        chapter
      );
    }
    default:
      return assertNever(lesson);
  }
}

function chapterLine(chapter: Readonly<Chapter>): string {
  const test =
    chapter.testQuizzes.length === 0 ? 'no test' : `test: ${chapter.testQuizzes.join(', ')}`;
  return `${chapter.id}: ${chapter.title} — ${test}`;
}

function quizLine(quiz: Readonly<QuizItem>): string {
  const answer = quiz.kind === 'move' ? quiz.accepted.join('/') : `option ${quiz.answerId}`;
  return `${quiz.id} (${quiz.kind}): ${quiz.prompt} → ${answer}`;
}

/** Human-readable course summary used by the authoring tools. */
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
    course.chapters.length === 0
      ? 'Chapters: none yet.'
      : `Chapters (${course.chapters.length}):\n${course.chapters.map(chapterLine).join('\n')}`,
    '',
    course.lessons.length === 0
      ? 'Lessons: none yet.'
      : `Lessons (${course.lessons.length}):\n${course.lessons.map((lesson) => lessonLine(lesson, course)).join('\n')}`,
    '',
    course.quizzes.length === 0
      ? 'Quizzes: none yet.'
      : `Quizzes (${course.quizzes.length}):\n${course.quizzes.map(quizLine).join('\n')}`
  );

  return lines.join('\n');
}
