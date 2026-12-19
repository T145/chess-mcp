import type { Chapter, Course, CourseProgress, Lesson, QuizItem } from './course.js';
import { assertNever } from './guards.js';

/**
 * Course completion and unlock rules, shared by the server (which refuses
 * attempts on locked material) and the web app (which renders the table of
 * contents). One module so the two can never disagree about what is open:
 *
 * - a lesson is complete when its steps are done (interactive), it was read or
 *   watched (informational, video), or — for a practice set — its questions are
 *   answered, and every quiz attached to it was answered correctly;
 * - a lesson unlocks once every lesson before it in its chapter is complete,
 *   and a chapter opens once the previous chapter is complete;
 * - a chapter test unlocks once the chapter's lessons are complete, and its
 *   result unlocks the next chapter;
 * - review quizzes (no lesson, no chapter test) unlock once the course is done.
 */
export type LessonStatus = 'locked' | 'open' | 'complete';

export interface OutlineLesson {
  readonly lesson: Lesson;
  readonly status: LessonStatus;
}

export interface OutlineTest {
  readonly quizzes: readonly QuizItem[];
  readonly locked: boolean;
  readonly complete: boolean;
  readonly passed: number;
}

export interface OutlineChapter {
  /** Chapter id, or '' for the trailing group of lessons without a chapter. */
  readonly id: string;
  readonly title: string;
  readonly lessons: readonly OutlineLesson[];
  readonly test: OutlineTest;
  readonly complete: boolean;
  readonly done: number;
  readonly total: number;
}

export interface CourseOutline {
  readonly chapters: readonly OutlineChapter[];
  /** Every lesson in outline order: chapter by chapter. */
  readonly lessons: readonly OutlineLesson[];
  /** Quizzes outside every lesson and chapter test. */
  readonly review: readonly QuizItem[];
  readonly reviewLocked: boolean;
  readonly reviewComplete: boolean;
  /** First unlocked, incomplete lesson: where a learner continues. */
  readonly currentLessonId: string | null;
}

const UNGROUPED_TITLE = 'Lessons';

function quizPassed(progress: Readonly<CourseProgress>, quizId: string): boolean {
  return (progress.quiz[quizId]?.correct ?? 0) > 0;
}

/** Quizzes that end a lesson; they count toward the lesson's completion. */
export function lessonQuizzes(course: Readonly<Course>, lessonId: string): QuizItem[] {
  return course.quizzes.filter((quiz) => quiz.lessonId === lessonId);
}

/**
 * Steps done (interactive), read/watched (informational, video), or always true
 * for a practice set, whose content is the questions attached to it.
 */
export function lessonContentComplete(
  lesson: Readonly<Lesson>,
  progress: Readonly<CourseProgress>
): boolean {
  switch (lesson.kind) {
    case 'interactive':
      return lesson.steps.every((step) => progress.completed.includes(`${lesson.id}:${step.ply}`));
    case 'informational':
    case 'video':
      return progress.read.includes(lesson.id);
    case 'practice':
      return true;
    default:
      return assertNever(lesson);
  }
}

export function lessonComplete(
  course: Readonly<Course>,
  lesson: Readonly<Lesson>,
  progress: Readonly<CourseProgress>
): boolean {
  return (
    lessonContentComplete(lesson, progress) &&
    lessonQuizzes(course, lesson.id).every((quiz) => quizPassed(progress, quiz.id))
  );
}

interface ChapterGroup {
  readonly id: string;
  readonly title: string;
  readonly lessons: readonly Lesson[];
  readonly testQuizzes: readonly QuizItem[];
}

function chapterGroups(course: Readonly<Course>): ChapterGroup[] {
  const groups = course.chapters.map((chapter: Readonly<Chapter>): ChapterGroup => {
    const testQuizzes: QuizItem[] = [];
    for (const quizId of chapter.testQuizzes) {
      const quiz = course.quizzes.find((candidate) => candidate.id === quizId);
      if (quiz) testQuizzes.push(quiz);
    }
    return {
      id: chapter.id,
      title: chapter.title,
      lessons: course.lessons.filter((lesson) => lesson.chapter === chapter.id),
      testQuizzes
    };
  });

  const known = new Set(course.chapters.map((chapter) => chapter.id));
  const ungrouped = course.lessons.filter(
    (lesson) => lesson.chapter === undefined || !known.has(lesson.chapter)
  );
  // A course whose author never created chapters still has a readable list.
  if (ungrouped.length > 0) {
    groups.push({ id: '', title: UNGROUPED_TITLE, lessons: ungrouped, testQuizzes: [] });
  }
  return groups;
}

export function courseOutline(
  course: Readonly<Course>,
  progress: Readonly<CourseProgress>
): CourseOutline {
  const chapters: OutlineChapter[] = [];
  const lessons: OutlineLesson[] = [];
  let priorComplete = true;

  for (const group of chapterGroups(course)) {
    let unlocked: boolean = priorComplete;
    const entries: OutlineLesson[] = [];
    for (const lesson of group.lessons) {
      const complete = lessonComplete(course, lesson, progress);
      const status: LessonStatus = complete ? 'complete' : unlocked ? 'open' : 'locked';
      unlocked = unlocked && complete;
      entries.push({ lesson, status });
    }

    const passed = group.testQuizzes.filter((quiz) => quizPassed(progress, quiz.id)).length;
    const testComplete = passed === group.testQuizzes.length;
    const complete: boolean = unlocked && testComplete;
    chapters.push({
      id: group.id,
      title: group.title,
      lessons: entries,
      test: {
        quizzes: group.testQuizzes,
        locked: !unlocked,
        complete: testComplete,
        passed
      },
      complete,
      done: entries.filter((entry) => entry.status === 'complete').length + passed,
      total: entries.length + group.testQuizzes.length
    });
    lessons.push(...entries);
    priorComplete = complete;
  }

  const testQuizIds = new Set(course.chapters.flatMap((chapter) => [...chapter.testQuizzes]));
  const review = course.quizzes.filter(
    (quiz) => quiz.lessonId === undefined && !testQuizIds.has(quiz.id)
  );
  const current = lessons.find((entry) => entry.status === 'open');

  return {
    chapters,
    lessons,
    review,
    reviewLocked: !priorComplete,
    reviewComplete: review.every((quiz) => quizPassed(progress, quiz.id)),
    currentLessonId: current?.lesson.id ?? null
  };
}

export function findOutlineLesson(
  outline: Readonly<CourseOutline>,
  lessonId: string
): OutlineLesson | undefined {
  return outline.lessons.find((entry) => entry.lesson.id === lessonId);
}

/** True while the quiz's own gate is shut: its lesson, its chapter test, or the course. */
export function quizLocked(
  quiz: Readonly<QuizItem>,
  progress: Readonly<CourseProgress>,
  outline: Readonly<CourseOutline>
): boolean {
  const chapter = outline.chapters.find((entry) =>
    entry.test.quizzes.some((candidate) => candidate.id === quiz.id)
  );
  if (chapter) return chapter.test.locked;
  if (quiz.lessonId !== undefined) {
    const entry = findOutlineLesson(outline, quiz.lessonId);
    return entry ? !lessonContentComplete(entry.lesson, progress) : true;
  }
  return outline.reviewLocked;
}
