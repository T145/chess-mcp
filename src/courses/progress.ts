import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { UserError } from '../errors.js';
import type { CourseProgress, ProgressView, QuizAttemptSummary } from '../shared/course.js';

const VERSION = 1;
const SAFE_ID = /^[\w-]{1,64}$/u;

export interface ProgressStoreOptions {
  /** Directory for saved progress. Omit or pass null to keep it in memory only. */
  readonly dataDir?: string | null;
}

export type ProgressEvent = { type: 'progress'; progress: CourseProgress };

type Listener = (event: Readonly<ProgressEvent>) => void;

interface ProgressFile {
  readonly version: 1;
  readonly courseId: string;
  readonly learners: Readonly<Record<string, CourseProgress>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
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
  const { learnerId, completed, quiz, updatedAt } = value;
  if (typeof learnerId !== 'string' || !SAFE_ID.test(learnerId)) return null;
  if (!Array.isArray(completed) || !completed.every((entry) => typeof entry === 'string')) {
    return null;
  }
  if (!isRecord(quiz)) return null;

  const parsedQuiz: Record<string, QuizAttemptSummary> = {};
  for (const [quizId, raw] of Object.entries(quiz)) {
    const summary = parseSummary(raw);
    if (!summary || !SAFE_ID.test(quizId)) return null;
    parsedQuiz[quizId] = summary;
  }
  if (!isFiniteNumber(updatedAt)) return null;

  return {
    courseId,
    learnerId,
    completed: [...new Set(completed)],
    quiz: parsedQuiz,
    updatedAt
  };
}

function parseFile(value: unknown): ProgressFile | null {
  if (!isRecord(value) || value.version !== VERSION) return null;
  const courseId = value.courseId;
  if (typeof courseId !== 'string' || !SAFE_ID.test(courseId)) return null;
  if (!isRecord(value.learners)) return null;

  const learners: Record<string, CourseProgress> = {};
  for (const raw of Object.values(value.learners)) {
    const parsed = parseProgress(raw, courseId);
    if (!parsed) return null;
    learners[parsed.learnerId] = parsed;
  }
  return { version: VERSION, courseId, learners };
}

function checkId(value: string, label: string): string {
  const trimmed = value.trim();
  if (!SAFE_ID.test(trimmed)) {
    throw new UserError(`${label} must match ${SAFE_ID}.`);
  }
  return trimmed;
}

function emptyProgress(courseId: string, learnerId: string): CourseProgress {
  return { courseId, learnerId, completed: [], quiz: {}, updatedAt: 0 };
}

/** Mutable working copy used inside {@link ProgressStore.update}. */
interface MutableCourseProgress {
  courseId: string;
  learnerId: string;
  completed: string[];
  quiz: Record<string, QuizAttemptSummary>;
  updatedAt: number;
}

/**
 * Per-learner course progress (completed step keys and quiz attempt counts).
 * One JSON file per course under `<data-dir>/course-progress/`, written
 * atomically and reloaded at startup. Failures never break course playback.
 */
export class ProgressStore {
  private readonly files = new Map<string, ProgressFile>();
  private readonly listeners = new Set<Listener>();
  private readonly progressDir: string | null;

  constructor(options: Readonly<ProgressStoreOptions> = {}) {
    const dataDir = options.dataDir ? path.resolve(options.dataDir) : null;
    this.progressDir = dataDir ? path.join(dataDir, 'course-progress') : null;
    this.restore();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get(courseId: string, learnerId: string): ProgressView {
    const id = checkId(courseId, 'courseId');
    const learner = checkId(learnerId, 'learnerId');
    const progress = this.files.get(id)?.learners[learner];
    return progress ? structuredClone(progress) : emptyProgress(id, learner);
  }

  /** Mark a lesson step complete. Idempotent, so replaying a step is harmless. */
  recordStep(
    courseId: string,
    learnerId: string,
    lessonId: string,
    ply: number
  ): ProgressView {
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

  /** Drop all progress for a deleted course. */
  remove(courseId: string): void {
    const id = checkId(courseId, 'courseId');
    this.files.delete(id);
    const file = this.fileFor(id);
    if (!file) return;
    try {
      rmSync(file, { force: true });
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

    const file = this.files.get(id) ?? { version: VERSION, courseId: id, learners: {} };
    const current = file.learners[learner] ?? emptyProgress(id, learner);
    const next: MutableCourseProgress = {
      ...current,
      completed: [...current.completed],
      quiz: structuredClone(current.quiz),
      updatedAt: Date.now()
    };
    mutate(next);
    const nextFile: ProgressFile = {
      ...file,
      learners: { ...file.learners, [learner]: next }
    };
    this.files.set(id, nextFile);
    this.save(nextFile);

    const result = structuredClone(next);
    this.emit({ type: 'progress', progress: result });
    return result;
  }

  private emit(event: Readonly<ProgressEvent>): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('ProgressStore listener failed:', error);
      }
    }
  }

  private fileFor(courseId: string): string | null {
    if (!this.progressDir) return null;
    const safeId = SAFE_ID.test(courseId) ? courseId : encodeURIComponent(courseId);
    return path.join(this.progressDir, `${safeId}.json`);
  }

  private save(file: ProgressFile): void {
    const target = this.fileFor(file.courseId);
    if (!target) return;
    try {
      mkdirSync(path.dirname(target), { recursive: true });
      const temporary = `${target}.tmp`;
      writeFileSync(temporary, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
      renameSync(temporary, target);
    } catch (error) {
      console.error(`Failed to save progress for ${file.courseId}:`, error);
    }
  }

  private restore(): void {
    if (!this.progressDir) return;
    let entries: string[];
    try {
      entries = readdirSync(this.progressDir);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const file = path.join(this.progressDir, entry);
      try {
        const parsed = parseFile(JSON.parse(readFileSync(file, 'utf8')));
        if (parsed) this.files.set(parsed.courseId, parsed);
        else console.warn(`Ignoring saved progress with an invalid format: ${file}`);
      } catch (error) {
        console.warn(`Ignoring unreadable saved progress ${file}:`, error);
      }
    }
  }
}

export type ProgressRoutes = Pick<
  ProgressStore,
  'get' | 'recordStep' | 'recordQuiz' | 'remove' | 'subscribe'
>;
