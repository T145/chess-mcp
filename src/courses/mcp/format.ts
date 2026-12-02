import type { Course, PublicCourse } from '../../shared/course.js';
import { formatSanLine, openingSide, type OpeningLine } from '../../shared/openings.js';

/** One-line description of a catalog opening, including the colour to learn it as. */
export function describeOpening(line: Readonly<OpeningLine>): string {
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
