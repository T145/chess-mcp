/**
 * Saved analysis library: named lines from the analysis board, grouped into
 * collections, persisted in SQLite when a data directory is given and kept in
 * memory otherwise.
 */
import { Chess } from 'chess.js';

import { openDatabase, type SqliteDatabase } from '../database.js';
import { UserError } from '../errors.js';
import { generateGameId } from '../ids.js';
import {
  MAX_ANALYSIS_MOVES,
  MAX_ANALYSIS_NAME,
  MAX_COLLECTION_NAME,
  normalizeAnalysisMoves,
  UNCOLLECTED_FILTER,
  type AnalysisCollection,
  type CreateAnalysisRequest,
  type SavedAnalysis,
  type SavedAnalysisMove,
  type UpdateAnalysisRequest
} from '../shared/analysisLibrary.js';
import { isRecord } from '../shared/guards.js';

interface AnalysisLibraryOptions {
  /** Directory for the SQLite database. Omit or null for memory only. */
  readonly dataDir?: string | null;
  readonly now?: () => number;
}

interface AnalysisRow {
  id: string;
  name: string;
  start_fen: string;
  moves: string;
  collection_id: string | null;
  created_at: number;
  updated_at: number;
}

interface CollectionRow {
  id: string;
  name: string;
  created_at: number;
  updated_at: number;
}

interface StoredCollection {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

const ANALYSIS_COLUMNS = 'id, name, start_fen, moves, collection_id, created_at, updated_at';
const COLLECTION_COLUMNS = 'id, name, created_at, updated_at';

/** The slice of the library the HTTP API needs (easy to fake in tests). */
export interface AnalysisLibraryRoutes {
  /**
   * Saved analyses, most recently updated first. `collectionId` limits the
   * list to one collection; `UNCOLLECTED_FILTER` selects unfiled ones. Omit
   * for every analysis.
   */
  list(collectionId?: string): SavedAnalysis[];
  get(id: string): SavedAnalysis;
  create(input: Readonly<CreateAnalysisRequest>): SavedAnalysis;
  update(id: string, patch: Readonly<UpdateAnalysisRequest>): SavedAnalysis;
  delete(id: string): void;
  listCollections(): AnalysisCollection[];
  createCollection(name: string): AnalysisCollection;
  renameCollection(id: string, name: string): AnalysisCollection;
  deleteCollection(id: string): void;
}

function copyAnalysis(analysis: Readonly<SavedAnalysis>): SavedAnalysis {
  return { ...analysis, moves: analysis.moves.map((move) => ({ ...move })) };
}

function copyCollection(
  collection: Readonly<StoredCollection>,
  analysisCount: number
): AnalysisCollection {
  return {
    id: collection.id,
    name: collection.name,
    analysisCount,
    createdAt: collection.createdAt,
    updatedAt: collection.updatedAt
  };
}

function isStoredMove(value: unknown): value is SavedAnalysisMove {
  return (
    isRecord(value) &&
    typeof value.uci === 'string' &&
    value.uci.length > 0 &&
    typeof value.san === 'string' &&
    value.san.length > 0
  );
}

/** Parse the stored moves JSON; returns null when the row is unreadable. */
function parseStoredMoves(text: string): SavedAnalysisMove[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const moves = parsed.filter((move) => isStoredMove(move));
  return moves.length === parsed.length ? moves : null;
}

function rowToAnalysis(row: Readonly<AnalysisRow>): SavedAnalysis | null {
  const moves = parseStoredMoves(row.moves);
  if (moves === null) return null;
  return {
    id: row.id,
    name: row.name,
    startFen: row.start_fen,
    moves,
    collectionId: row.collection_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export class AnalysisLibrary implements AnalysisLibraryRoutes {
  private readonly items = new Map<string, SavedAnalysis>();
  private readonly collections = new Map<string, StoredCollection>();
  private readonly db: SqliteDatabase | null;
  private readonly now: () => number;

  constructor(options: Readonly<AnalysisLibraryOptions> = {}) {
    this.db = options.dataDir ? openDatabase(options.dataDir) : null;
    this.now = options.now ?? (() => Date.now());
    this.restore();
  }

  /** Saved analyses, most recently updated first, optionally filtered by collection. */
  list(collectionId?: string): SavedAnalysis[] {
    return [...this.items.values()]
      .filter((analysis) => {
        if (collectionId === undefined) return true;
        if (collectionId === UNCOLLECTED_FILTER) return analysis.collectionId === null;
        return analysis.collectionId === collectionId;
      })
      .toSorted(
        (left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id)
      )
      .map((analysis) => copyAnalysis(analysis));
  }

  get(id: string): SavedAnalysis {
    return copyAnalysis(this.entry(id));
  }

  create(input: Readonly<CreateAnalysisRequest>): SavedAnalysis {
    const startFen = this.cleanStartFen(input.startFen);
    const moves = this.cleanMoves(startFen, input.moves);
    const collectionId =
      input.collectionId === undefined || input.collectionId === null
        ? null
        : this.resolveCollectionId(input.collectionId);
    const now = this.now();
    const name = this.cleanName(input.name, this.defaultName(now));
    const analysis: SavedAnalysis = {
      id: generateGameId((candidate) => this.items.has(candidate)),
      name,
      startFen,
      moves,
      collectionId,
      createdAt: now,
      updatedAt: now
    };
    this.items.set(analysis.id, analysis);
    this.persist(analysis);
    return copyAnalysis(analysis);
  }

  update(id: string, patch: Readonly<UpdateAnalysisRequest>): SavedAnalysis {
    const existing = this.entry(id);
    const name = patch.name === undefined ? existing.name : this.cleanName(patch.name);
    const collectionId =
      patch.collectionId === undefined
        ? existing.collectionId
        : this.resolveCollectionId(patch.collectionId);
    if (name === existing.name && collectionId === existing.collectionId) {
      return copyAnalysis(existing);
    }
    const next: SavedAnalysis = { ...existing, name, collectionId, updatedAt: this.now() };
    this.items.set(next.id, next);
    this.persist(next);
    return copyAnalysis(next);
  }

  delete(id: string): void {
    const existing = this.entry(id);
    this.items.delete(existing.id);
    this.db?.prepare<[string]>('DELETE FROM saved_analyses WHERE id = ?').run(existing.id);
  }

  /** Collections with how many analyses each holds, ordered by name. */
  listCollections(): AnalysisCollection[] {
    return [...this.collections.values()]
      .toSorted(
        (left, right) =>
          left.name.localeCompare(right.name, 'en', { sensitivity: 'base' }) ||
          left.id.localeCompare(right.id)
      )
      .map((collection) => copyCollection(collection, this.collectionCount(collection.id)));
  }

  createCollection(name: string): AnalysisCollection {
    const clean = this.cleanCollectionName(name);
    this.assertUniqueCollectionName(clean);
    const now = this.now();
    const collection: StoredCollection = {
      id: generateGameId((candidate) => this.collections.has(candidate)),
      name: clean,
      createdAt: now,
      updatedAt: now
    };
    this.collections.set(collection.id, collection);
    this.persistCollection(collection);
    return copyCollection(collection, 0);
  }

  renameCollection(id: string, name: string): AnalysisCollection {
    const existing = this.collectionEntry(id);
    const clean = this.cleanCollectionName(name);
    this.assertUniqueCollectionName(clean, existing.id);
    if (clean === existing.name) {
      return copyCollection(existing, this.collectionCount(existing.id));
    }
    const next: StoredCollection = { ...existing, name: clean, updatedAt: this.now() };
    this.collections.set(next.id, next);
    this.persistCollection(next);
    return copyCollection(next, this.collectionCount(next.id));
  }

  /** Remove a collection; its analyses stay saved and become uncollected. */
  deleteCollection(id: string): void {
    const existing = this.collectionEntry(id);
    for (const [analysisId, analysis] of this.items) {
      if (analysis.collectionId === existing.id) {
        this.items.set(analysisId, { ...analysis, collectionId: null });
      }
    }
    this.db
      ?.prepare<[string]>('UPDATE saved_analyses SET collection_id = NULL WHERE collection_id = ?')
      .run(existing.id);
    this.db?.prepare<[string]>('DELETE FROM analysis_collections WHERE id = ?').run(existing.id);
    this.collections.delete(existing.id);
  }

  close(): void {
    if (this.db?.open === true) this.db.close();
  }

  private entry(id: string): SavedAnalysis {
    const key = id.trim().toLowerCase();
    const analysis = this.items.get(key);
    if (!analysis) throw new UserError(`Saved analysis not found: ${id}.`);
    return analysis;
  }

  private collectionEntry(id: string): StoredCollection {
    const key = id.trim().toLowerCase();
    const collection = this.collections.get(key);
    if (!collection) throw new UserError(`Collection not found: ${id}.`);
    return collection;
  }

  private collectionCount(collectionId: string): number {
    let count = 0;
    for (const analysis of this.items.values()) {
      if (analysis.collectionId === collectionId) count += 1;
    }
    return count;
  }

  private resolveCollectionId(value: string | null): string | null {
    if (value === null) return null;
    return this.collectionEntry(value).id;
  }

  private cleanCollectionName(value: string): string {
    const name = value.trim();
    if (name.length === 0 || name.length > MAX_COLLECTION_NAME) {
      throw new UserError(`Collection names must be 1-${MAX_COLLECTION_NAME} characters.`);
    }
    return name;
  }

  private assertUniqueCollectionName(name: string, exceptId?: string): void {
    const key = name.toLowerCase();
    for (const collection of this.collections.values()) {
      if (collection.id !== exceptId && collection.name.toLowerCase() === key) {
        throw new UserError(`A collection named "${name}" already exists.`);
      }
    }
  }

  private cleanStartFen(value: string): string {
    const trimmed = value.trim();
    try {
      return new Chess(trimmed).fen();
    } catch {
      throw new UserError(`"${trimmed}" is not a valid FEN.`);
    }
  }

  private cleanMoves(
    startFen: string,
    moves: readonly { readonly uci: string }[]
  ): SavedAnalysisMove[] {
    if (moves.length > MAX_ANALYSIS_MOVES) {
      throw new UserError(`An analysis can hold at most ${MAX_ANALYSIS_MOVES} moves.`);
    }
    try {
      return normalizeAnalysisMoves(startFen, moves);
    } catch (error) {
      throw new UserError(error instanceof Error ? error.message : String(error));
    }
  }

  private defaultName(now: number): string {
    return `Analysis ${new Date(now).toISOString().slice(0, 10)}`;
  }

  private cleanName(value: string | undefined, fallback?: string): string {
    if (value === undefined) {
      if (fallback === undefined) throw new UserError('Enter an analysis name.');
      return fallback;
    }
    const name = value.trim();
    if (name.length === 0 || name.length > MAX_ANALYSIS_NAME) {
      throw new UserError(`Analysis names must be 1-${MAX_ANALYSIS_NAME} characters.`);
    }
    return name;
  }

  private persist(analysis: Readonly<SavedAnalysis>): void {
    this.db
      ?.prepare<[string, string, string, string, string | null, number, number]>(
        `INSERT INTO saved_analyses (${ANALYSIS_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           start_fen = excluded.start_fen,
           moves = excluded.moves,
           collection_id = excluded.collection_id,
           updated_at = excluded.updated_at`
      )
      .run(
        analysis.id,
        analysis.name,
        analysis.startFen,
        JSON.stringify(analysis.moves),
        analysis.collectionId,
        analysis.createdAt,
        analysis.updatedAt
      );
  }

  private persistCollection(collection: Readonly<StoredCollection>): void {
    this.db
      ?.prepare<[string, string, number, number]>(
        `INSERT INTO analysis_collections (${COLLECTION_COLUMNS}) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           updated_at = excluded.updated_at`
      )
      .run(collection.id, collection.name, collection.createdAt, collection.updatedAt);
  }

  private restore(): void {
    if (!this.db) return;
    const collectionRows = this.db
      .prepare<[], CollectionRow>(`SELECT ${COLLECTION_COLUMNS} FROM analysis_collections`)
      .all();
    for (const row of collectionRows) {
      this.collections.set(row.id, {
        id: row.id,
        name: row.name,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      });
    }

    const rows = this.db
      .prepare<[], AnalysisRow>(`SELECT ${ANALYSIS_COLUMNS} FROM saved_analyses`)
      .all();
    for (const row of rows) {
      const analysis = rowToAnalysis(row);
      if (!analysis) continue;
      // A dangling collection reference (corrupt row) is treated as unfiled.
      const collectionId =
        analysis.collectionId !== null && this.collections.has(analysis.collectionId)
          ? analysis.collectionId
          : null;
      this.items.set(analysis.id, { ...analysis, collectionId });
    }
  }
}
