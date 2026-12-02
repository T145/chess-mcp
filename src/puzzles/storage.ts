import path from 'node:path';

import { openDatabase, type SqliteDatabase } from '../database.js';
import type { PuzzleQuery } from '../shared/puzzles.js';
import type { StoredPuzzle } from './core.js';

interface PuzzleRow {
  id: string;
  fen: string;
  moves: string;
  solver: string;
  rating: number;
  themes: string;
  opening_tags: string;
  game_url: string | null;
  setup_move: string | null;
  source: string;
}

const COLUMNS =
  'id, fen, moves, solver, rating, themes, opening_tags, game_url, setup_move, source';

function toStoredPuzzle(row: Readonly<PuzzleRow>): StoredPuzzle {
  return {
    id: row.id,
    fen: row.fen,
    moves: row.moves,
    solver: row.solver === 'black' ? 'black' : 'white',
    rating: row.rating,
    themes: row.themes,
    openingTags: row.opening_tags,
    gameUrl: row.game_url,
    setupMove: row.setup_move,
    source: row.source
  };
}

/**
 * SQLite repository for the local puzzle index. The rows are a curated sample
 * of the Lichess puzzles, so random access stays cheap without shipping a
 * multi-gigabyte file.
 */
export class PuzzleStorage {
  readonly dataDir: string;
  private readonly db: SqliteDatabase;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.db = openDatabase(this.dataDir);
  }

  count(): number {
    const row = this.db.prepare<[], { total: number }>('SELECT COUNT(*) AS total FROM puzzles').get();
    return row?.total ?? 0;
  }

  /** Replace/insert puzzles in one transaction. Rows are deduplicated by id. */
  insertMany(puzzles: readonly StoredPuzzle[]): void {
    if (puzzles.length === 0) return;
    const insert = this.db.prepare<
      [string, string, string, string, number, string, string, string | null, string | null, string]
    >(
      `INSERT INTO puzzles (id, fen, moves, solver, rating, themes, opening_tags, game_url, setup_move, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         fen = excluded.fen,
         moves = excluded.moves,
         solver = excluded.solver,
         rating = excluded.rating,
         themes = excluded.themes,
         opening_tags = excluded.opening_tags,
         game_url = excluded.game_url,
         setup_move = excluded.setup_move,
         source = excluded.source`
    );

    this.db.transaction(() => {
      for (const puzzle of puzzles) {
        insert.run(
          puzzle.id,
          puzzle.fen,
          puzzle.moves,
          puzzle.solver,
          puzzle.rating,
          puzzle.themes,
          puzzle.openingTags,
          puzzle.gameUrl,
          puzzle.setupMove,
          puzzle.source
        );
      }
    })();
  }

  get(id: string): StoredPuzzle | null {
    const row = this.db
      .prepare<[string], PuzzleRow>(`SELECT ${COLUMNS} FROM puzzles WHERE id = ?`)
      .get(id);
    return row ? toStoredPuzzle(row) : null;
  }

  /**
   * Pick a random puzzle near `rating` and/or carrying `theme`. When a rating
   * window is empty the search widens to the whole index while keeping the theme,
   * so a thin sample still has something to serve for that theme.
   */
  next(query: Readonly<PuzzleQuery> = {}): StoredPuzzle | null {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (query.rating !== undefined) {
      clauses.push('rating BETWEEN ? AND ?');
      params.push(Math.max(0, query.rating - 200), query.rating + 200);
    }
    if (query.theme) {
      clauses.push("(' ' || themes || ' ') LIKE ?");
      params.push(`% ${query.theme} %`);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `SELECT ${COLUMNS} FROM puzzles ${where} ORDER BY RANDOM() LIMIT 1`;
    let row = this.db.prepare<unknown[], PuzzleRow>(sql).get(...params);

    if (!row && query.rating !== undefined) {
      if (query.theme) {
        row = this.db
          .prepare<unknown[], PuzzleRow>(
            `SELECT ${COLUMNS} FROM puzzles WHERE (' ' || themes || ' ') LIKE ? ORDER BY RANDOM() LIMIT 1`
          )
          .get(`% ${query.theme} %`);
      } else {
        row = this.db
          .prepare<[], PuzzleRow>(`SELECT ${COLUMNS} FROM puzzles ORDER BY RANDOM() LIMIT 1`)
          .get();
      }
    }

    return row ? toStoredPuzzle(row) : null;
  }

  clearSource(source: string): void {
    this.db.prepare<[string]>('DELETE FROM puzzles WHERE source = ?').run(source);
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}
