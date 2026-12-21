import { openDatabase, type SqliteDatabase } from '../database.js';
import {
  applyPuzzleOutcome,
  EMPTY_PUZZLE_STATS,
  type PuzzleOutcome,
  type PuzzleStats
} from '../shared/puzzles.js';

/** Minimal surface the service needs (easy to fake in tests). */
export interface PuzzleStatsStoreLike {
  /**
   * The account's counters, or null when none are stored. Null distinguishes a
   * fresh account (which adopts the browser's local counters) from one reset to
   * zero (which keeps an all-zero row).
   */
  stats(profileId: string): PuzzleStats | null;
  /** Fold one checked move into the counters and return them. */
  record(profileId: string, outcome: Readonly<PuzzleOutcome>): PuzzleStats;
  /** Seed an account that has none yet; existing counters win. */
  adopt(profileId: string, stats: Readonly<PuzzleStats>): PuzzleStats;
  /** Zero the counters. The row stays so old local counters are not adopted again. */
  reset(profileId: string): PuzzleStats;
  close(): void;
}

interface StatsRow {
  solved: number;
  attempted: number;
  streak: number;
  best_streak: number;
}

function clampCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

/** Counters can arrive from a client, so clamp them and keep the invariants. */
function toRow(stats: Readonly<PuzzleStats>): StatsRow {
  const solved = clampCount(stats.solved);
  const streak = clampCount(stats.streak);
  return {
    solved,
    attempted: Math.max(clampCount(stats.attempted), solved),
    streak,
    best_streak: Math.max(clampCount(stats.bestStreak), streak)
  };
}

function fromRow(row: Readonly<StatsRow>): PuzzleStats {
  return {
    solved: row.solved,
    attempted: row.attempted,
    streak: row.streak,
    bestStreak: row.best_streak
  };
}

/**
 * Per-account puzzle training counters (solved, attempted, streak, best streak).
 * Rows cascade with the account and have no FK to `puzzles(id)`, so counters
 * survive the index being re-imported.
 */
export class PuzzleStatsStore implements PuzzleStatsStoreLike {
  private readonly db: SqliteDatabase;

  constructor(dataDir: string) {
    this.db = openDatabase(dataDir);
  }

  stats(profileId: string): PuzzleStats | null {
    const row = this.db
      .prepare<[string], StatsRow>(
        'SELECT solved, attempted, streak, best_streak FROM puzzle_stats WHERE profile_id = ?'
      )
      .get(profileId);
    return row ? fromRow(row) : null;
  }

  record(profileId: string, outcome: Readonly<PuzzleOutcome>): PuzzleStats {
    return this.db.transaction((): PuzzleStats => {
      const next = applyPuzzleOutcome(this.stats(profileId) ?? EMPTY_PUZZLE_STATS, outcome);
      this.write(profileId, toRow(next));
      return next;
    })();
  }

  adopt(profileId: string, stats: Readonly<PuzzleStats>): PuzzleStats {
    return this.db.transaction((): PuzzleStats => {
      const existing = this.stats(profileId);
      if (existing) return existing;
      const adopted = toRow(stats);
      this.write(profileId, adopted);
      return fromRow(adopted);
    })();
  }

  reset(profileId: string): PuzzleStats {
    return this.db.transaction((): PuzzleStats => {
      const cleared = toRow(EMPTY_PUZZLE_STATS);
      this.write(profileId, cleared);
      return fromRow(cleared);
    })();
  }

  close(): void {
    if (this.db.open) this.db.close();
  }

  private write(profileId: string, row: Readonly<StatsRow>): void {
    this.db
      .prepare<[string, number, number, number, number, number]>(
        `INSERT INTO puzzle_stats (profile_id, solved, attempted, streak, best_streak, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET
           solved = excluded.solved,
           attempted = excluded.attempted,
           streak = excluded.streak,
           best_streak = excluded.best_streak,
           updated_at = excluded.updated_at`
      )
      .run(profileId, row.solved, row.attempted, row.streak, row.best_streak, Date.now());
  }
}
