import { UserError } from '../errors.js';
import { generateGameId } from '../ids.js';
import type {
  Chapter,
  Course,
  CourseOpening,
  CourseSnapshot,
  Lesson,
  PublicCourse,
  QuizItem
} from '../shared/course.js';
import type { Color, SeatKind } from '../shared/protocol.js';
import { Emitter } from '../shared/emitter.js';
import { cleanDisplayName } from '../shared/text.js';
import { hashToken, newToken } from '../tokens.js';
import { CourseStorage } from './storage.js';
import {
  chapterTestProblem,
  normalizeChapter,
  normalizeCourse,
  normalizeLesson,
  normalizeQuiz
} from './validate.js';

interface CreateCourseOptions {
  title: string;
  side: Color;
  opening?: CourseOpening | null;
  authorKind: SeatKind;
  authorName: string;
  description?: string;
}

interface CourseStoreOptions {
  /** Directory for saved courses. Omit or pass null to keep them in memory only. */
  dataDir?: string | null;
}

interface CreatedCourse {
  course: PublicCourse;
  token: string;
}

interface AddedLesson {
  course: PublicCourse;
  lesson: Lesson;
}

interface AddedChapter {
  course: PublicCourse;
  chapter: Chapter;
}

interface AddedQuiz {
  course: PublicCourse;
  quiz: QuizItem;
}

/** A course built around an opening starts with an empty history chapter. */
const HISTORY_CHAPTER = { id: 'history', title: 'History' };

type CourseEvent = { type: 'course'; course: PublicCourse } | { type: 'deleted'; id: string };

type Listener = (event: Readonly<CourseEvent>) => void;

const MAX_COURSES = 100;

/**
 * In-memory course aggregate with optional JSON persistence. It mirrors
 * {@link GameStore} (ids, author tokens, events, eviction) but deliberately
 * shares no game state: a course has no seats, clock, or result.
 */
export class CourseStore {
  private readonly courses = new Map<string, CourseSnapshot>();
  private readonly events = new Emitter<CourseEvent>('CourseStore');
  readonly storage: CourseStorage | null;

  constructor(options: Readonly<CourseStoreOptions> = {}) {
    this.storage = options.dataDir ? new CourseStorage(options.dataDir) : null;
    this.restore();
  }

  subscribe(listener: Listener): () => void {
    return this.events.subscribe(listener);
  }

  list(): PublicCourse[] {
    return [...this.courses.values()]
      .map((snapshot) => snapshot.course)
      .toSorted((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Close the SQLite connection. */
  dispose(): void {
    this.storage?.close();
  }

  get(id: string): PublicCourse {
    return this.entry(id).course;
  }

  create(options: Readonly<CreateCourseOptions>): CreatedCourse {
    this.evictIfNeeded();

    const id = generateGameId((candidate) => this.courses.has(candidate));
    const now = Date.now();
    const course = normalizeCourse({
      id,
      title: options.title,
      side: options.side,
      opening: options.opening ?? null,
      author: { kind: options.authorKind, name: cleanDisplayName(options.authorName, 'Author') },
      status: 'draft',
      chapters: options.opening ? [HISTORY_CHAPTER] : [],
      lessons: [],
      quizzes: [],
      createdAt: now,
      updatedAt: now,
      ...(options.description ? { description: options.description } : {})
    });

    const token = newToken();
    const snapshot: CourseSnapshot = {
      version: 1,
      course,
      authorTokenHash: hashToken(token)
    };
    this.courses.set(id, snapshot);
    this.persist(snapshot);
    return { course, token };
  }

  addLesson(id: string, token: string, input: unknown): AddedLesson {
    const snapshot = this.authorized(id, token);
    const lesson = normalizeLesson(input);
    this.requireChapter(snapshot.course, lesson);
    if (snapshot.course.lessons.some((existing) => existing.id === lesson.id)) {
      throw new UserError(`Lesson id "${lesson.id}" already exists in this course.`);
    }

    const course: Course = {
      ...snapshot.course,
      lessons: [...snapshot.course.lessons, lesson],
      updatedAt: Date.now()
    };
    const next = this.replace(snapshot, course);
    return { course: next.course, lesson };
  }

  /**
   * Replace a lesson in place (same id). `addLesson` only appends, but a lesson
   * often needs a correction once a learner reaches it (a wrong step
   * explanation, a fixed FEN, an extra variation). Keeping the lesson's position
   * — and its id — means quizzes that point at it with `lessonId` stay attached
   * and the course order does not change.
   */
  updateLesson(id: string, token: string, input: unknown): AddedLesson {
    const snapshot = this.authorized(id, token);
    const lesson = normalizeLesson(input);
    this.requireChapter(snapshot.course, lesson);
    const index = snapshot.course.lessons.findIndex((existing) => existing.id === lesson.id);
    if (index < 0) {
      throw new UserError(
        `Lesson "${lesson.id}" does not exist in this course. Use add_lesson to create it.`
      );
    }

    const lessons = [...snapshot.course.lessons];
    lessons[index] = lesson;
    const course: Course = { ...snapshot.course, lessons, updatedAt: Date.now() };
    const next = this.replace(snapshot, course);
    return { course: next.course, lesson };
  }

  addQuiz(id: string, token: string, input: unknown): AddedQuiz {
    const snapshot = this.authorized(id, token);
    const quiz = normalizeQuiz(input);
    if (snapshot.course.quizzes.some((existing) => existing.id === quiz.id)) {
      throw new UserError(`Quiz id "${quiz.id}" already exists in this course.`);
    }
    const lessonId = quiz.lessonId;
    if (lessonId && !snapshot.course.lessons.some((lesson) => lesson.id === lessonId)) {
      throw new UserError(`Quiz "${quiz.id}" refers to unknown lesson "${lessonId}".`);
    }

    const course: Course = {
      ...snapshot.course,
      quizzes: [...snapshot.course.quizzes, quiz],
      updatedAt: Date.now()
    };
    const next = this.replace(snapshot, course);
    return { course: next.course, quiz };
  }

  /**
   * Replace a quiz in place (same id). A published question often needs a
   * correction once a learner hits it; {@link updateLesson} is the lesson
   * equivalent.
   */
  updateQuiz(id: string, token: string, input: unknown): AddedQuiz {
    const snapshot = this.authorized(id, token);
    const quiz = normalizeQuiz(input);
    const index = snapshot.course.quizzes.findIndex((existing) => existing.id === quiz.id);
    if (index < 0) {
      throw new UserError(
        `Quiz "${quiz.id}" does not exist in this course. Use add_quiz to create it.`
      );
    }
    const lessonId = quiz.lessonId;
    if (lessonId && !snapshot.course.lessons.some((lesson) => lesson.id === lessonId)) {
      throw new UserError(`Quiz "${quiz.id}" refers to unknown lesson "${lessonId}".`);
    }

    const quizzes = [...snapshot.course.quizzes];
    quizzes[index] = quiz;
    const course: Course = { ...snapshot.course, quizzes, updatedAt: Date.now() };
    const next = this.replace(snapshot, course);
    return { course: next.course, quiz };
  }

  /** Append a chapter divider; its ids become valid `lesson.chapter` values. */
  addChapter(id: string, token: string, input: unknown): AddedChapter {
    const snapshot = this.authorized(id, token);
    const chapter = normalizeChapter(input);
    if (snapshot.course.chapters.some((existing) => existing.id === chapter.id)) {
      throw new UserError(`Chapter id "${chapter.id}" already exists in this course.`);
    }
    this.requireTestQuizzes(snapshot.course, chapter);
    const course: Course = {
      ...snapshot.course,
      chapters: [...snapshot.course.chapters, chapter],
      updatedAt: Date.now()
    };
    const next = this.replace(snapshot, course);
    return { course: next.course, chapter };
  }

  /** Replace a chapter in place (same id), typically to attach its test. */
  updateChapter(id: string, token: string, input: unknown): AddedChapter {
    const snapshot = this.authorized(id, token);
    const chapter = normalizeChapter(input);
    const index = snapshot.course.chapters.findIndex((existing) => existing.id === chapter.id);
    if (index < 0) {
      throw new UserError(
        `Chapter "${chapter.id}" does not exist in this course. Use add_chapter to create it.`
      );
    }
    this.requireTestQuizzes(snapshot.course, chapter);
    const chapters = [...snapshot.course.chapters];
    chapters[index] = chapter;
    const course: Course = { ...snapshot.course, chapters, updatedAt: Date.now() };
    const next = this.replace(snapshot, course);
    return { course: next.course, chapter };
  }

  publish(id: string, token: string): PublicCourse {
    const snapshot = this.authorized(id, token);
    if (snapshot.course.lessons.length === 0) {
      throw new UserError('Add at least one lesson before publishing the course.');
    }
    const course: Course = { ...snapshot.course, status: 'ready', updatedAt: Date.now() };
    return this.replace(snapshot, course).course;
  }

  delete(id: string): void {
    const snapshot = this.entry(id);
    this.courses.delete(snapshot.course.id);
    this.storage?.remove(snapshot.course.id);
    this.emit({ type: 'deleted', id: snapshot.course.id });
  }

  private entry(id: string): CourseSnapshot {
    const key = id.trim().toLowerCase();
    const snapshot = this.courses.get(key);
    if (!snapshot) {
      throw new UserError(`Course not found: ${id}. Use list_courses to see available courses.`);
    }
    return snapshot;
  }

  private authorized(id: string, token: string): CourseSnapshot {
    const snapshot = this.entry(id);
    if (snapshot.authorTokenHash !== hashToken(token)) {
      throw new UserError(
        'Invalid author token for this course. Pass the author_token returned by create_course.'
      );
    }
    return snapshot;
  }

  /** A lesson may name a chapter, but not one that has not been added yet. */
  private requireChapter(course: Readonly<Course>, lesson: Readonly<Lesson>): void {
    if (lesson.chapter === undefined) return;
    if (!course.chapters.some((chapter) => chapter.id === lesson.chapter)) {
      throw new UserError(
        `Chapter not found: ${lesson.chapter}. Use add_chapter to create it first.`
      );
    }
  }

  /** Chapter tests answer existing quizzes, each of them in one chapter only. */
  private requireTestQuizzes(course: Readonly<Course>, chapter: Readonly<Chapter>): void {
    const problem = chapterTestProblem(course, chapter);
    if (problem) throw new UserError(problem);
  }

  /** Store a validated course and broadcast it. */
  private replace(previous: Readonly<CourseSnapshot>, course: Readonly<Course>): CourseSnapshot {
    const snapshot: CourseSnapshot = {
      version: 1,
      course,
      authorTokenHash: previous.authorTokenHash
    };
    this.courses.set(course.id, snapshot);
    this.persist(snapshot);
    return snapshot;
  }

  private persist(snapshot: Readonly<CourseSnapshot>): void {
    this.storage?.save(snapshot);
    this.emit({ type: 'course', course: snapshot.course });
  }

  private restore(): void {
    if (!this.storage) return;
    for (const snapshot of this.storage.load()) {
      if (this.courses.has(snapshot.course.id)) continue;
      this.courses.set(snapshot.course.id, snapshot);
    }
    this.evictIfNeeded();
  }

  private emit(event: Readonly<CourseEvent>): void {
    this.events.emit(event);
  }

  private evictIfNeeded(): void {
    if (this.courses.size < MAX_COURSES) return;

    const all = [...this.courses.values()];
    const victim =
      all
        .filter((snapshot) => snapshot.course.status === 'ready')
        .toSorted((a, b) => a.course.createdAt - b.course.createdAt)[0] ??
      all.toSorted((a, b) => a.course.createdAt - b.course.createdAt)[0];

    if (victim) {
      this.courses.delete(victim.course.id);
      this.storage?.remove(victim.course.id);
      this.emit({ type: 'deleted', id: victim.course.id });
    }
  }
}

export type CourseRoutes = Pick<
  CourseStore,
  | 'list'
  | 'get'
  | 'create'
  | 'addChapter'
  | 'updateChapter'
  | 'addLesson'
  | 'updateLesson'
  | 'addQuiz'
  | 'updateQuiz'
  | 'publish'
  | 'delete'
  | 'subscribe'
>;
