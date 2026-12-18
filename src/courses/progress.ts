import { openDatabase, type SqliteDatabase } from '../database.js';
import { UserError } from '../errors.js';
import type { CourseProgress, ProgressView, QuizAttemptSummary } from '../shared/course.js';
import { Emitter } from '../shared/emitter.js';
import { ID_PATTERN, isFiniteNumber, isRecord } from '../shared/guards.js';

interface ProgressStoreOptions {
  /** Directory for saved progress. Omit or pass null to keep it in memory only. */
  readonly dataDir?: string | null;
}

type ProgressEvent = { type: 'progress'; progress: CourseProgress };

type Listener = (event: Readonly<ProgressEvent>) => void;

interface ProgressFile {
  readonly courseId: string;
  readonly learners: Readonly<Record<string, CourseProgress>>;
}

function parseSummary(value: unknown): QuizAttemptSummary | null {
  if (!isRecord(value)) return null;
  const { attempts, correct } = value;
  if (!isFiniteNumber(attempts) || !isFiniteNumber(correct)) return null;
  if (attempts < 0 || correct < 0 || correct > attempts) return null;
  if (!Number.isInteger(attempts) || !Number.isInteger(correct)) return null;
  return { attempts, correct };
}

function parseProgress(value: unknown, courseId: string): CourseProgress | null {
  if (!isRecord(value)) return null;
  const { learnerId, completed, read, quiz, updatedAt } = value;
  if (typeof learnerId !== 'string' || !ID_PATTERN.test(learnerId)) return null;
  if (!Array.isArray(completed) || !completed.every((entry) => typeof entry === 'string')) {
    return null;
  }
  // Rows written before informational lessons existed have no `read` list.
  if (
    read !== undefined &&
    (!Array.isArray(read) || !read.every((entry) => typeof entry === 'string'))
  ) {
    return null;
  }
  if (!isRecord(quiz)) return null;

  const parsedQuiz: Record<string, QuizAttemptSummary> = {};
  for (const [quizId, raw] of Object.entries(quiz)) {
    const summary = parseSummary(raw);
    if (!summary || !ID_PATTERN.test(quizId)) return null;
    parsedQuiz[quizId] = summary;
  }
  if (!isFiniteNumber(updatedAt)) return null;

  const readList: string[] = Array.isArray(read) ? read : [];

  return {
    courseId,
    learnerId,
    completed: [...new Set(completed)],
    read: [...new Set(readList)],
    quiz: parsedQuiz,
    updatedAt
  };
}

function checkId(value: string, label: string): string {
  const trimmed = value.trim();
  if (!ID_PATTERN.test(trimmed)) {
    throw new UserError(`${label} must match ${ID_PATTERN}.`);
  }
  return trimmed;
}

function emptyProgress(courseId: string, learnerId: string): CourseProgress {
  return { courseId, learnerId, completed: [], read: [], quiz: {}, updatedAt: 0 };
}

/** Mutable working copy used inside {@link ProgressStore.update}. */
interface MutableCourseProgress {
  courseId: string;
  learnerId: string;
  completed: string[];
  read: string[];
  quiz: Record<string, QuizAttemptSummary>;
  updatedAt: number;
}

/**
 * Per-learner course progress (completed step keys and quiz attempt counts).
 * A learner is the signed-in account's id, or the browser's own learner id while
 * signed out. Rows live in SQLite (`course_progress`) and are cached in memory
 * for fast lookup; writes are write-through and failures never break playback.
 */
export class ProgressStore {
  private readonly files = new Map<string, ProgressFile>();
  private readonly events = new Emitter<ProgressEvent>('ProgressStore');
  private readonly db: SqliteDatabase | null;

  constructor(options: Readonly<ProgressStoreOptions> = {}) {
    this.db = options.dataDir ? openDatabase(options.dataDir) : null;
    this.restore();
  }

  /** Close the SQLite connection. */
  dispose(): void {
    if (this.db?.open) this.db.close();
  }

  subscribe(listener: Listener): () => void {
    return this.events.subscribe(listener);
  }

  get(courseId: string, learnerId: string): ProgressView {
    const id = checkId(courseId, 'courseId');
    const learner = checkId(learnerId, 'learnerId');
    const progress = this.files.get(id)?.learners[learner];
    return progress ? structuredClone(progress) : emptyProgress(id, learner);
  }

  /** Mark a lesson step complete. Idempotent, so replaying a step is harmless. */
  recordStep(courseId: string, learnerId: string, lessonId: string, ply: number): ProgressView {
    const lesson = checkId(lessonId, 'lessonId');
    if (!Number.isInteger(ply) || ply < 1) {
      throw new UserError('ply must be a positive integer.');
    }
    return this.update(courseId, learnerId, (progress) => {
      const key = `${lesson}:${ply}`;
      if (!progress.completed.includes(key)) progress.completed.push(key);
    });
  }

  recordQuiz(courseId: string, learnerId: string, quizId: string, correct: boolean): ProgressView {
    const quiz = checkId(quizId, 'quizId');
    return this.update(courseId, learnerId, (progress) => {
      const summary = progress.quiz[quiz] ?? { attempts: 0, correct: 0 };
      progress.quiz[quiz] = {
        attempts: summary.attempts + 1,
        correct: summary.correct + (correct ? 1 : 0)
      };
    });
  }

  /** Mark an informational lesson as read. Idempotent, like a completed step. */
  recordRead(courseId: string, learnerId: string, lessonId: string): ProgressView {
    const lesson = checkId(lessonId, 'lessonId');
    return this.update(courseId, learnerId, (progress) => {
      if (!progress.read.includes(lesson)) progress.read.push(lesson);
    });
  }

  /** Drop all progress for a deleted course. */
  remove(courseId: string): void {
    const id = checkId(courseId, 'courseId');
    this.files.delete(id);
    try {
      this.db?.prepare<[string]>('DELETE FROM course_progress WHERE course_id = ?').run(id);
    } catch (error) {
      console.error(`Failed to delete saved progress for ${id}:`, error);
    }
  }

  private update(
    courseId: string,
    learnerId: string,
    mutate: (progress: MutableCourseProgress) => void
  ): ProgressView {
    const id = checkId(courseId, 'courseId');
    const learner = checkId(learnerId, 'learnerId');

    const file = this.files.get(id) ?? { courseId: id, learners: {} };
    const current = file.learners[learner] ?? emptyProgress(id, learner);
    const next: MutableCourseProgress = {
      ...current,
      completed: [...current.completed],
      read: [...current.read],
      quiz: structuredClone(current.quiz),
      updatedAt: Date.now()
    };
    mutate(next);
    const nextFile: ProgressFile = {
      ...file,
      learners: { ...file.learners, [learner]: next }
    };
    this.files.set(id, nextFile);
    this.saveProgress(next);

    const result = structuredClone(next);
    this.emit({ type: 'progress', progress: result });
    return result;
  }

  private emit(event: Readonly<ProgressEvent>): void {
    this.events.emit(event);
  }

  private saveProgress(progress: Readonly<CourseProgress>): void {
    if (!this.db) return;
    try {
      this.db
        .prepare<[string, string, string, number]>(
          `INSERT INTO course_progress (course_id, learner_id, data, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(course_id, learner_id) DO UPDATE SET
             data = excluded.data,
             updated_at = excluded.updated_at`
        )
        .run(progress.courseId, progress.learnerId, JSON.stringify(progress), progress.updatedAt);
    } catch (error) {
      console.error(`Failed to save progress for ${progress.courseId}:`, error);
    }
  }

  private restore(): void {
    if (!this.db) return;

    const rows = this.db
      .prepare<[], { course_id: string; data: string }>(
        'SELECT course_id, data FROM course_progress ORDER BY course_id ASC'
      )
      .all();

    for (const row of rows) {
      try {
        const progress = parseProgress(JSON.parse(row.data), row.course_id);
        if (!progress) {
          console.warn(`Ignoring saved progress with an invalid format: ${row.course_id}`);
          continue;
        }
        const existing = this.files.get(row.course_id) ?? {
          courseId: row.course_id,
          learners: {}
        };
        this.files.set(row.course_id, {
          ...existing,
          learners: { ...existing.learners, [progress.learnerId]: progress }
        });
      } catch (error) {
        console.warn(`Ignoring unreadable saved progress ${row.course_id}:`, error);
      }
    }
  }
}

export type ProgressRoutes = Pick<
  ProgressStore,
  'get' | 'recordStep' | 'recordRead' | 'recordQuiz' | 'remove' | 'subscribe'
>;
