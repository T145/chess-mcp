import path from 'node:path';

import { openDatabase, type SqliteDatabase } from './database.js';
import type { GameSnapshot } from './game.js';
import { parseSnapshot } from './gameSnapshot.js';
import { parseReviewSummary } from './review/summary.js';
import type { ReviewSummary } from './shared/protocol.js';

// Re-exported so existing callers keep importing it from storage, while tools
// that only need the path can import the dependency-free module directly.
export { resolveDataDir } from './shared/paths.js';
export type { DataDirOptions } from './shared/paths.js';

/**
 * Stores games and reviews in the shared SQLite database. Writes are wrapped by
 * SQLite transactions; a failed write is logged rather than crashing the server.
 */
export class GameStorage {
  readonly dataDir: string;
  private readonly db: SqliteDatabase;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.db = openDatabase(this.dataDir);
  }

  load(): GameSnapshot[] {
    const rows = this.db
      .prepare<[], { id: string; snapshot: string }>(
        'SELECT id, snapshot FROM games ORDER BY updated_at ASC'
      )
      .all();

    const snapshots: GameSnapshot[] = [];
    for (const row of rows) {
      try {
        const snapshot = parseSnapshot(JSON.parse(row.snapshot));
        if (snapshot) snapshots.push(snapshot);
        else console.warn(`Ignoring saved game with an invalid format: ${row.id}`);
      } catch (error) {
        console.warn(`Ignoring unreadable saved game ${row.id}:`, error);
      }
    }
    return snapshots;
  }

  save(snapshot: GameSnapshot): void {
    try {
      this.db
        .prepare<[string, string, number, number]>(
          `INSERT INTO games (id, snapshot, created_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             snapshot = excluded.snapshot,
             updated_at = excluded.updated_at`
        )
        .run(snapshot.id, JSON.stringify(snapshot), snapshot.createdAt, snapshot.updatedAt);
    } catch (error) {
      console.error(`Failed to save game ${snapshot.id} to ${this.dataDir}:`, error);
    }
  }

  remove(id: string): void {
    try {
      this.db.prepare<[string]>('DELETE FROM games WHERE id = ?').run(id);
    } catch (error) {
      console.error(`Failed to delete saved game ${id} from ${this.dataDir}:`, error);
    }
  }

  loadReview(gameId: string): ReviewSummary | null {
    const row = this.db
      .prepare<[string], { summary: string }>('SELECT summary FROM reviews WHERE game_id = ?')
      .get(gameId);
    if (!row) return null;

    try {
      const review = parseReviewSummary(JSON.parse(row.summary));
      if (!review) console.warn(`Ignoring saved review with an invalid format: ${gameId}`);
      return review;
    } catch (error) {
      console.warn(`Ignoring unreadable saved review ${gameId}:`, error);
      return null;
    }
  }

  saveReview(review: Readonly<ReviewSummary>): void {
    try {
      this.db
        .prepare<[string, string, number, number]>(
          `INSERT INTO reviews (game_id, summary, created_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(game_id) DO UPDATE SET
             summary = excluded.summary,
             updated_at = excluded.updated_at`
        )
        .run(review.gameId, JSON.stringify(review), review.createdAt, review.createdAt);
    } catch (error) {
      console.error(`Failed to save review for ${review.gameId} to ${this.dataDir}:`, error);
    }
  }

  removeReview(gameId: string): void {
    try {
      this.db.prepare<[string]>('DELETE FROM reviews WHERE game_id = ?').run(gameId);
    } catch (error) {
      console.error(`Failed to delete saved review ${gameId} from ${this.dataDir}:`, error);
    }
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}

/** The storage surface GameStore and review code depend on. */
export type GameStorageView = Pick<
  GameStorage,
  'dataDir' | 'load' | 'save' | 'remove' | 'loadReview' | 'saveReview' | 'removeReview' | 'close'
>;
