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
  title: string | null;
  published_at: number | null;
  image_url: string | null;
  source_url: string | null;
  popularity: number;
  plays: number;
}

const COLUMNS =
  'id, fen, moves, solver, rating, themes, opening_tags, game_url, setup_move, source, ' +
  'title, published_at, image_url, source_url, popularity, plays';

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
    source: row.source,
    title: row.title,
    publishedAt: row.published_at,
    imageUrl: row.image_url,
    sourceUrl: row.source_url,
    popularity: row.popularity,
    plays: row.plays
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

  /** Stored puzzle count, optionally for one source (e.g. "lichess"). */
  count(source?: string): number {
    const row = source
      ? this.db
          .prepare<[string], { total: number }>(
            'SELECT COUNT(*) AS total FROM puzzles WHERE source = ?'
          )
          .get(source)
      : this.db.prepare<[], { total: number }>('SELECT COUNT(*) AS total FROM puzzles').get();
    return row?.total ?? 0;
  }

  /** Replace/insert puzzles in one transaction. Rows are deduplicated by id. */
  insertMany(puzzles: readonly StoredPuzzle[]): void {
    if (puzzles.length === 0) return;
    const insert = this.db.prepare<
      [
        string,
        string,
        string,
        string,
        number,
        string,
        string,
        string | null,
        string | null,
        string,
        string | null,
        number | null,
        string | null,
        string | null,
        number,
        number
      ]
    >(
      `INSERT INTO puzzles (id, fen, moves, solver, rating, themes, opening_tags, game_url,
         setup_move, source, title, published_at, image_url, source_url, popularity, plays)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         fen = excluded.fen,
         moves = excluded.moves,
         solver = excluded.solver,
         rating = excluded.rating,
         themes = excluded.themes,
         opening_tags = excluded.opening_tags,
         game_url = excluded.game_url,
         setup_move = excluded.setup_move,
         source = excluded.source,
         title = excluded.title,
         published_at = excluded.published_at,
         image_url = excluded.image_url,
         source_url = excluded.source_url,
         popularity = excluded.popularity,
         plays = excluded.plays`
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
          puzzle.source,
          puzzle.title,
          puzzle.publishedAt,
          puzzle.imageUrl,
          puzzle.sourceUrl,
          puzzle.popularity,
          puzzle.plays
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
   * `skipAttemptedBy` hides puzzles the account already rated (the ledger lives
   * in the same database); it is relaxed before the rating band and the theme,
   * so a solver who rated everything still gets a puzzle.
   */
  next(
    query: Readonly<PuzzleQuery> = {},
    skipAttemptedBy: string | null = null
  ): StoredPuzzle | null {
    const theme = query.theme ?? null;
    const rating = query.rating;
    const levels = [
      { rating: rating !== undefined, skip: skipAttemptedBy !== null },
      { rating: false, skip: skipAttemptedBy !== null },
      { rating: rating !== undefined, skip: false }
    ];
    const tried = new Set<string>();

    for (const level of levels) {
      const key = `${level.rating ? 'rating' : 'any'}:${level.skip ? 'skip' : 'all'}`;
      if (tried.has(key)) continue;
      tried.add(key);

      const clauses: string[] = [];
      const params: (string | number)[] = [];
      if (level.rating && rating !== undefined) {
        // Unrated source puzzles (Chess.com, rating 0) are wildcards in every
        // band, so the daily and random puzzles sit in the total training pool.
        clauses.push('(rating = 0 OR rating BETWEEN ? AND ?)');
        params.push(Math.max(0, rating - 200), rating + 200);
      }
      if (theme) {
        clauses.push("(' ' || themes || ' ') LIKE ?");
        params.push(`% ${theme} %`);
      }
      if (level.skip) {
        clauses.push(
          'NOT EXISTS (SELECT 1 FROM puzzle_attempts a WHERE a.profile_id = ? AND a.puzzle_id = puzzles.id)'
        );
        params.push(skipAttemptedBy ?? '');
        clauses.push(
          'NOT EXISTS (SELECT 1 FROM puzzle_history h WHERE h.profile_id = ? AND h.puzzle_id = puzzles.id AND h.solved = 1)'
        );
        params.push(skipAttemptedBy ?? '');
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const row = this.db
        .prepare<unknown[], PuzzleRow>(
          `SELECT ${COLUMNS} FROM puzzles ${where} ORDER BY RANDOM() LIMIT 1`
        )
        .get(...params);
      if (row) return toStoredPuzzle(row);
    }

    return null;
  }

  /** Stored Chess.com daily puzzles, keyed by UTC date, oldest first. */
  listChessComDates(): Array<{ date: string; title: string | null }> {
    const rows = this.db
      .prepare<[], { id: string; title: string | null }>(
        "SELECT id, title FROM puzzles WHERE source = 'chesscom' AND id LIKE 'chesscom-daily-%' ORDER BY id"
      )
      .all();
    const dates: Array<{ date: string; title: string | null }> = [];
    for (const row of rows) {
      const date = row.id.slice('chesscom-daily-'.length);
      if (/^\d{4}-\d{2}-\d{2}$/u.test(date)) dates.push({ date, title: row.title });
    }
    return dates;
  }

  clearSource(source: string): void {
    this.db.prepare<[string]>('DELETE FROM puzzles WHERE source = ?').run(source);
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}
