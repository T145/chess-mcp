/**
 * Saved analysis library: named lines from the analysis board, persisted in
 * SQLite when a data directory is given and kept in memory otherwise.
 */
import { Chess } from 'chess.js';

import { openDatabase, type SqliteDatabase } from '../database.js';
import { UserError } from '../errors.js';
import { generateGameId } from '../ids.js';
import {
  MAX_ANALYSIS_MOVES,
  MAX_ANALYSIS_NAME,
  normalizeAnalysisMoves,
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
  created_at: number;
  updated_at: number;
}

const COLUMNS = 'id, name, start_fen, moves, created_at, updated_at';

/** The slice of the library the HTTP API needs (easy to fake in tests). */
export interface AnalysisLibraryRoutes {
  list(): SavedAnalysis[];
  get(id: string): SavedAnalysis;
  create(input: Readonly<CreateAnalysisRequest>): SavedAnalysis;
  update(id: string, patch: Readonly<UpdateAnalysisRequest>): SavedAnalysis;
  delete(id: string): void;
}

function copyAnalysis(analysis: Readonly<SavedAnalysis>): SavedAnalysis {
  return { ...analysis, moves: analysis.moves.map((move) => ({ ...move })) };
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
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export class AnalysisLibrary implements AnalysisLibraryRoutes {
  private readonly items = new Map<string, SavedAnalysis>();
  private readonly db: SqliteDatabase | null;
  private readonly now: () => number;

  constructor(options: Readonly<AnalysisLibraryOptions> = {}) {
    this.db = options.dataDir ? openDatabase(options.dataDir) : null;
    this.now = options.now ?? (() => Date.now());
    this.restore();
  }

  /** Saved analyses, most recently updated first. */
  list(): SavedAnalysis[] {
    return [...this.items.values()]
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
    const now = this.now();
    const name = this.cleanName(input.name, this.defaultName(now));
    const analysis: SavedAnalysis = {
      id: generateGameId((candidate) => this.items.has(candidate)),
      name,
      startFen,
      moves,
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
    if (name === existing.name) return copyAnalysis(existing);
    const next: SavedAnalysis = { ...existing, name, updatedAt: this.now() };
    this.items.set(next.id, next);
    this.persist(next);
    return copyAnalysis(next);
  }

  delete(id: string): void {
    const existing = this.entry(id);
    this.items.delete(existing.id);
    this.db?.prepare<[string]>('DELETE FROM saved_analyses WHERE id = ?').run(existing.id);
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
      ?.prepare<[string, string, string, string, number, number]>(
        `INSERT INTO saved_analyses (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           start_fen = excluded.start_fen,
           moves = excluded.moves,
           updated_at = excluded.updated_at`
      )
      .run(
        analysis.id,
        analysis.name,
        analysis.startFen,
        JSON.stringify(analysis.moves),
        analysis.createdAt,
        analysis.updatedAt
      );
  }

  private restore(): void {
    if (!this.db) return;
    const rows = this.db.prepare<[], AnalysisRow>(`SELECT ${COLUMNS} FROM saved_analyses`).all();
    for (const row of rows) {
      const analysis = rowToAnalysis(row);
      if (analysis) this.items.set(analysis.id, analysis);
    }
  }
}
