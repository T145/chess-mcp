import { openDatabase, type SqliteDatabase } from '../database.js';
import type { PuzzleHistoryEntry, PuzzleHistoryInput } from '../shared/puzzles.js';

/** Minimal surface the service needs (easy to fake in tests). */
export interface PuzzleHistoryStoreLike {
  /** Record one settled attempt and return it with its assigned id and timestamp. */
  record(profileId: string, entry: Readonly<PuzzleHistoryInput>): PuzzleHistoryEntry;
  /** The account's attempts, newest first. */
  list(profileId: string, limit?: number): PuzzleHistoryEntry[];
  /** Delete every stored attempt for the account. */
  clear(profileId: string): void;
  close(): void;
}

interface HistoryOptions {
  /** Directory for the shared SQLite database; omit or null for memory only. */
  readonly dataDir?: string | null;
  /** Clock for the recorded timestamp; defaults to Date.now. */
  readonly now?: () => number;
}

interface HistoryRow {
  id: number;
  profile_id: string;
  puzzle_id: string;
  puzzle_rating: number | null;
  themes: string;
  solved: number;
  score: number;
  steps: number;
  hints: number;
  rating_delta: number | null;
  created_at: number;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const COLUMNS =
  'id, profile_id, puzzle_id, puzzle_rating, themes, solved, score, steps, hints, rating_delta, created_at';

function splitThemes(themes: string): string[] {
  return themes.split(' ').filter((tag) => tag.length > 0);
}

function fromRow(row: Readonly<HistoryRow>): PuzzleHistoryEntry {
  return {
    id: row.id,
    puzzleId: row.puzzle_id,
    puzzleRating: row.puzzle_rating,
    themes: splitThemes(row.themes),
    solved: row.solved !== 0,
    score: row.score,
    steps: row.steps,
    hints: row.hints,
    ratingDelta: row.rating_delta,
    createdAt: row.created_at
  };
}

function copyEntry(entry: Readonly<PuzzleHistoryEntry>): PuzzleHistoryEntry {
  return {
    id: entry.id,
    puzzleId: entry.puzzleId,
    puzzleRating: entry.puzzleRating,
    themes: [...entry.themes],
    solved: entry.solved,
    score: entry.score,
    steps: entry.steps,
    hints: entry.hints,
    ratingDelta: entry.ratingDelta,
    createdAt: entry.createdAt
  };
}

/** Clamp caller-supplied totals so a bad input cannot corrupt the ledger. */
function cleanEntry(
  entry: Readonly<PuzzleHistoryInput>,
  createdAt: number
): PuzzleHistoryInput & { readonly createdAt: number } {
  return {
    puzzleId: entry.puzzleId,
    puzzleRating:
      entry.puzzleRating === null || !Number.isFinite(entry.puzzleRating)
        ? null
        : Math.round(entry.puzzleRating),
    themes: entry.themes.filter((tag) => tag.length > 0),
    solved: entry.solved,
    score: Math.min(1, Math.max(0, Number.isFinite(entry.score) ? entry.score : 0)),
    steps: Math.max(0, Math.trunc(Number.isFinite(entry.steps) ? entry.steps : 0)),
    hints: Math.max(0, Math.trunc(Number.isFinite(entry.hints) ? entry.hints : 0)),
    ratingDelta:
      entry.ratingDelta === null || !Number.isFinite(entry.ratingDelta)
        ? null
        : Math.round(entry.ratingDelta),
    createdAt
  };
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit)));
}

/**
 * Settled puzzle attempts per account. Rows live in `puzzle_history`, cascade
 * with the account, and have no FK to `puzzles(id)`, so history survives the
 * index being wiped and re-imported. Without a data directory the store keeps
 * the same shape in memory (useful for tests).
 */
export class PuzzleHistoryStore implements PuzzleHistoryStoreLike {
  private readonly db: SqliteDatabase | null;
  private readonly now: () => number;
  private readonly memory = new Map<string, PuzzleHistoryEntry[]>();
  private nextMemoryId = 1;

  constructor(options: Readonly<HistoryOptions> = {}) {
    this.db = options.dataDir ? openDatabase(options.dataDir) : null;
    this.now = options.now ?? (() => Date.now());
  }

  record(profileId: string, entry: Readonly<PuzzleHistoryInput>): PuzzleHistoryEntry {
    const clean = cleanEntry(entry, this.now());
    if (!this.db) {
      const stored: PuzzleHistoryEntry = { id: this.nextMemoryId, ...clean };
      this.nextMemoryId += 1;
      const rows = this.memory.get(profileId) ?? [];
      rows.push(stored);
      this.memory.set(profileId, rows);
      return { ...stored, themes: [...stored.themes] };
    }

    const inserted = this.db
      .prepare<
        [
          string,
          string,
          number | null,
          string,
          number,
          number,
          number,
          number,
          number | null,
          number
        ]
      >(
        `INSERT INTO puzzle_history (
           profile_id, puzzle_id, puzzle_rating, themes, solved, score, steps, hints,
           rating_delta, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        profileId,
        clean.puzzleId,
        clean.puzzleRating,
        clean.themes.join(' '),
        clean.solved ? 1 : 0,
        clean.score,
        clean.steps,
        clean.hints,
        clean.ratingDelta,
        clean.createdAt
      );
    return { id: Number(inserted.lastInsertRowid), ...clean, themes: [...clean.themes] };
  }

  list(profileId: string, limit?: number): PuzzleHistoryEntry[] {
    const count = clampLimit(limit);
    if (!this.db) {
      return (this.memory.get(profileId) ?? [])
        .toSorted((a, b) => b.createdAt - a.createdAt || b.id - a.id)
        .slice(0, count)
        .map((entry) => copyEntry(entry));
    }

    return this.db
      .prepare<[string, number], HistoryRow>(
        `SELECT ${COLUMNS} FROM puzzle_history
         WHERE profile_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      )
      .all(profileId, count)
      .map((row) => fromRow(row));
  }

  clear(profileId: string): void {
    if (!this.db) {
      this.memory.delete(profileId);
      return;
    }
    this.db.prepare<[string]>('DELETE FROM puzzle_history WHERE profile_id = ?').run(profileId);
  }

  close(): void {
    this.memory.clear();
    if (this.db?.open) this.db.close();
  }
}
