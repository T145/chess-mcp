import { openDatabase, type SqliteDatabase } from '../database.js';
import type { PuzzleRating, PuzzleRatingUpdate } from '../shared/puzzles.js';
import { PUZZLE_RATING_START, updateRating } from './rating.js';

interface PuzzleRatingRecordInput {
  readonly puzzleId: string;
  /** The puzzle's rating from the index. */
  readonly puzzleRating: number;
  /**
   * Fraction of the puzzle completed: 1 for a clean solve, `steps /
   * totalSteps` for a miss. Clamped to [0, 1].
   */
  readonly score: number;
  /** True when a hint was used; recorded so the update carries the penalty flag. */
  readonly hinted?: boolean;
}

/** Minimal surface the service needs (easy to fake in tests). */
export interface PuzzleRatingStoreLike {
  /** The account's current rating; unrated accounts get the provisional start. */
  rating(profileId: string): PuzzleRating;
  /**
   * Rate an attempt. Returns null when the account already rated this puzzle,
   * so replaying an old puzzle never moves the rating twice.
   */
  record(profileId: string, input: Readonly<PuzzleRatingRecordInput>): PuzzleRatingUpdate | null;
  close(): void;
}

interface RatingRow {
  profile_id: string;
  rating: number;
  games: number;
}

interface AttemptRow {
  profile_id: string;
}

/**
 * Per-account puzzle ratings and the once-per-puzzle attempt ledger. Rows
 * cascade with the account, so an evicted account takes its rating history
 * with it. The ledger intentionally does not reference `puzzles(id)`: the
 * index is wiped and re-imported on updates, and rated attempts must survive.
 */
export class PuzzleRatingStore implements PuzzleRatingStoreLike {
  private readonly db: SqliteDatabase;

  constructor(dataDir: string) {
    this.db = openDatabase(dataDir);
  }

  rating(profileId: string): PuzzleRating {
    const row = this.db
      .prepare<[string], RatingRow>(
        'SELECT profile_id, rating, games FROM puzzle_ratings WHERE profile_id = ?'
      )
      .get(profileId);
    return row
      ? { rating: row.rating, games: row.games }
      : { rating: PUZZLE_RATING_START, games: 0 };
  }

  record(profileId: string, input: Readonly<PuzzleRatingRecordInput>): PuzzleRatingUpdate | null {
    return this.db.transaction((): PuzzleRatingUpdate | null => {
      const prior = this.db
        .prepare<[string, string], AttemptRow>(
          'SELECT profile_id FROM puzzle_attempts WHERE profile_id = ? AND puzzle_id = ?'
        )
        .get(profileId, input.puzzleId);
      if (prior) return null;

      const score = Math.min(1, Math.max(0, input.score));
      const solved = score === 1;
      const current = this.rating(profileId);
      const exchange = updateRating({
        rating: current.rating,
        games: current.games,
        opponent: input.puzzleRating,
        score
      });
      const now = Date.now();

      this.db
        .prepare<[string, number, number, number]>(
          `INSERT INTO puzzle_ratings (profile_id, rating, games, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(profile_id) DO UPDATE SET
             rating = excluded.rating,
             games = excluded.games,
             updated_at = excluded.updated_at`
        )
        .run(profileId, exchange.after, current.games + 1, now);

      this.db
        .prepare<[string, string, number, number, number, number, number, number, number]>(
          `INSERT INTO puzzle_attempts (
             profile_id, puzzle_id, puzzle_rating, solved, score, before, after, delta, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          profileId,
          input.puzzleId,
          Math.round(input.puzzleRating),
          solved ? 1 : 0,
          score,
          exchange.before,
          exchange.after,
          exchange.delta,
          now
        );

      return {
        rating: exchange.after,
        games: current.games + 1,
        before: exchange.before,
        delta: exchange.delta,
        puzzleRating: Math.round(input.puzzleRating),
        score,
        hinted: input.hinted === true
      };
    })();
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}
