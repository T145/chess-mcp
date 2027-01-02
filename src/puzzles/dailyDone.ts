import { openDatabase, type SqliteDatabase } from '../database.js';
import { isUtcDate } from './chesscom.js';

/** Minimal surface the service needs (easy to fake in tests). */
export interface PuzzleDailyDoneStoreLike {
  /** Mark one day's daily puzzle as solved for an account; idempotent. */
  mark(profileId: string, day: string): void;
  /** The days the account has solved, oldest first. */
  days(profileId: string): string[];
  close(): void;
}

interface DailyDoneOptions {
  /** Directory for the shared SQLite database; omit or null for memory only. */
  readonly dataDir?: string | null;
  readonly now?: () => number;
}

/**
 * Completed Chess.com daily puzzles per account, backing the daily calendar's
 * check marks. Rows cascade with the account and live apart from attempt
 * history, so clearing history keeps the calendar marks.
 */
export class PuzzleDailyDoneStore implements PuzzleDailyDoneStoreLike {
  private readonly db: SqliteDatabase | null;
  private readonly now: () => number;
  private readonly memory = new Map<string, Set<string>>();

  constructor(options: Readonly<DailyDoneOptions> = {}) {
    this.db = options.dataDir ? openDatabase(options.dataDir) : null;
    this.now = options.now ?? (() => Date.now());
  }

  mark(profileId: string, day: string): void {
    if (!isUtcDate(day)) return;
    if (!this.db) {
      const days = this.memory.get(profileId) ?? new Set<string>();
      days.add(day);
      this.memory.set(profileId, days);
      return;
    }
    this.db
      .prepare<[string, string, number]>(
        `INSERT INTO puzzle_daily_done (profile_id, day, completed_at)
         VALUES (?, ?, ?)
         ON CONFLICT(profile_id, day) DO NOTHING`
      )
      .run(profileId, day, this.now());
  }

  days(profileId: string): string[] {
    if (!this.db) {
      return [...(this.memory.get(profileId) ?? [])].toSorted();
    }
    return this.db
      .prepare<[string], { day: string }>(
        'SELECT day FROM puzzle_daily_done WHERE profile_id = ? ORDER BY day'
      )
      .all(profileId)
      .map((row) => row.day);
  }

  close(): void {
    if (this.db?.open) this.db.close();
  }
}
