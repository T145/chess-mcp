import { openDatabase, type SqliteDatabase } from '../database.js';

/**
 * Who is solving a puzzle. Signed-in accounts are tracked in SQLite; anonymous
 * play is tracked in memory per client address, so a signed-out solver cannot
 * skip ahead either (the position at a later step is only returned once the
 * earlier steps were answered correctly).
 */
export interface PuzzleSolver {
  /** Signed-in account, or null for anonymous play. */
  readonly profileId: string | null;
  /** Client address; anonymous progress is keyed by it. */
  readonly clientKey: string;
}

/**
 * How far each solver has legitimately advanced in a puzzle. The service reads
 * the frontier before checking a move and raises it after a correct one, which
 * is what makes the rating score server-verified rather than client-declared.
 */
export interface PuzzleProgressStoreLike {
  /** Highest solution step reached; 0 for a puzzle the solver has not started. */
  step(solver: Readonly<PuzzleSolver>, puzzleId: string): number;
  /** Raise the frontier after a correct move. Never lowers it. */
  advance(solver: Readonly<PuzzleSolver>, puzzleId: string, step: number): void;
  /** Count one hint used on the attempt and return the running total. */
  recordHint(solver: Readonly<PuzzleSolver>, puzzleId: string): number;
  /** Hints used on this solver's attempt so far. */
  hints(solver: Readonly<PuzzleSolver>, puzzleId: string): number;
  /** Hints used on the current unsolved step; resets when the frontier advances. */
  stepHints(solver: Readonly<PuzzleSolver>, puzzleId: string): number;
  /** Clear recorded hints once the attempt settles, so a new attempt starts fresh. */
  resetHints(solver: Readonly<PuzzleSolver>, puzzleId: string): void;
  close(): void;
}

/** Anonymous entries held in memory; enough for many browsers on one machine. */
const ANONYMOUS_LIMIT = 4_096;
const ANONYMOUS_TTL_MS = 6 * 60 * 60 * 1_000;

interface ProgressRow {
  step: number;
  hints: number;
  step_hints: number;
}

interface AnonymousProgress {
  step: number;
  hints: number;
  stepHints: number;
  at: number;
}

function anonymousKey(clientKey: string, puzzleId: string): string {
  return `${clientKey}\u0000${puzzleId}`;
}

/**
 * Per-solver solution progress. Account rows live in `puzzle_progress` so a
 * server restart (or a dev watcher) never forgets how far a signed-in solver
 * got, and they cascade with the account. Anonymous progress is best-effort
 * memory: losing it only means that client replays from the first move.
 */
export class PuzzleProgressStore implements PuzzleProgressStoreLike {
  private readonly db: SqliteDatabase;
  private readonly anonymous = new Map<string, AnonymousProgress>();

  constructor(dataDir: string) {
    this.db = openDatabase(dataDir);
  }

  step(solver: Readonly<PuzzleSolver>, puzzleId: string): number {
    if (!solver.profileId) {
      return this.anonymous.get(anonymousKey(solver.clientKey, puzzleId))?.step ?? 0;
    }
    const row = this.db
      .prepare<[string, string], ProgressRow>(
        'SELECT step, hints, step_hints FROM puzzle_progress WHERE profile_id = ? AND puzzle_id = ?'
      )
      .get(solver.profileId, puzzleId);
    return row?.step ?? 0;
  }

  advance(solver: Readonly<PuzzleSolver>, puzzleId: string, step: number): void {
    const target = Number.isFinite(step) ? Math.max(0, Math.trunc(step)) : 0;
    // The start position needs no row: an untouched puzzle already reads as 0.
    if (target === 0) return;

    if (!solver.profileId) {
      this.rememberAnonymous(solver.clientKey, puzzleId, target);
      return;
    }
    // Moving the frontier starts a fresh step, so the per-step hint level
    // restarts while the attempt's total hint count keeps the rating penalty.
    this.db
      .prepare<[string, string, number, number]>(
        `INSERT INTO puzzle_progress (profile_id, puzzle_id, step, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(profile_id, puzzle_id) DO UPDATE SET
           step = MAX(puzzle_progress.step, excluded.step),
           step_hints = CASE
             WHEN excluded.step > puzzle_progress.step THEN 0
             ELSE puzzle_progress.step_hints
           END,
           updated_at = excluded.updated_at`
      )
      .run(solver.profileId, puzzleId, target, Date.now());
  }

  recordHint(solver: Readonly<PuzzleSolver>, puzzleId: string): number {
    if (!solver.profileId) {
      const key = anonymousKey(solver.clientKey, puzzleId);
      const prior = this.anonymous.get(key);
      const hints = (prior?.hints ?? 0) + 1;
      this.anonymous.set(key, {
        step: prior?.step ?? 0,
        hints,
        stepHints: (prior?.stepHints ?? 0) + 1,
        at: Date.now()
      });
      if (this.anonymous.size > ANONYMOUS_LIMIT) this.pruneAnonymous();
      return hints;
    }
    const row = this.db
      .prepare<[string, string, number], { hints: number }>(
        `INSERT INTO puzzle_progress (profile_id, puzzle_id, step, hints, step_hints, updated_at)
         VALUES (?, ?, 0, 1, 1, ?)
         ON CONFLICT(profile_id, puzzle_id) DO UPDATE SET
           hints = puzzle_progress.hints + 1,
           step_hints = puzzle_progress.step_hints + 1,
           updated_at = excluded.updated_at
         RETURNING hints`
      )
      .get(solver.profileId, puzzleId, Date.now());
    return row?.hints ?? 1;
  }

  hints(solver: Readonly<PuzzleSolver>, puzzleId: string): number {
    if (!solver.profileId) {
      return this.anonymous.get(anonymousKey(solver.clientKey, puzzleId))?.hints ?? 0;
    }
    const row = this.db
      .prepare<[string, string], ProgressRow>(
        'SELECT step, hints, step_hints FROM puzzle_progress WHERE profile_id = ? AND puzzle_id = ?'
      )
      .get(solver.profileId, puzzleId);
    return row?.hints ?? 0;
  }

  stepHints(solver: Readonly<PuzzleSolver>, puzzleId: string): number {
    if (!solver.profileId) {
      return this.anonymous.get(anonymousKey(solver.clientKey, puzzleId))?.stepHints ?? 0;
    }
    const row = this.db
      .prepare<[string, string], ProgressRow>(
        'SELECT step, hints, step_hints FROM puzzle_progress WHERE profile_id = ? AND puzzle_id = ?'
      )
      .get(solver.profileId, puzzleId);
    return row?.step_hints ?? 0;
  }

  resetHints(solver: Readonly<PuzzleSolver>, puzzleId: string): void {
    if (!solver.profileId) {
      const key = anonymousKey(solver.clientKey, puzzleId);
      const prior = this.anonymous.get(key);
      if (!prior) return;
      this.anonymous.set(key, { ...prior, hints: 0, stepHints: 0 });
      return;
    }
    this.db
      .prepare<[string, string]>(
        'UPDATE puzzle_progress SET hints = 0, step_hints = 0 WHERE profile_id = ? AND puzzle_id = ?'
      )
      .run(solver.profileId, puzzleId);
  }

  close(): void {
    this.anonymous.clear();
    if (this.db.open) this.db.close();
  }

  private rememberAnonymous(clientKey: string, puzzleId: string, target: number): void {
    const key = anonymousKey(clientKey, puzzleId);
    const prior = this.anonymous.get(key);
    const advanced = target > (prior?.step ?? 0);
    this.anonymous.set(key, {
      step: Math.max(prior?.step ?? 0, target),
      hints: prior?.hints ?? 0,
      stepHints: advanced ? 0 : (prior?.stepHints ?? 0),
      at: Date.now()
    });
    if (this.anonymous.size > ANONYMOUS_LIMIT) this.pruneAnonymous();
  }

  /** Drop expired entries, then the oldest ones until the map is back in bounds. */
  private pruneAnonymous(): void {
    const now = Date.now();
    for (const [key, entry] of this.anonymous) {
      if (now - entry.at > ANONYMOUS_TTL_MS) this.anonymous.delete(key);
    }
    for (const key of this.anonymous.keys()) {
      if (this.anonymous.size <= ANONYMOUS_LIMIT) break;
      this.anonymous.delete(key);
    }
  }
}
