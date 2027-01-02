/**
 * Chess.com publishes a daily puzzle and a random past puzzle through its
 * public API. Both carry the position, a PGN whose moves are the solution, and
 * presentation metadata (title, page, publish time, image) that Lichess rows do
 * not have. Chess.com does not rate its puzzles, so they are stored unrated.
 */
import { Chess } from 'chess.js';

import { UserError } from '../errors.js';
import { isFiniteNumber, isRecord } from '../shared/guards.js';
import type { ChessComPuzzleMeta } from '../shared/puzzles.js';
import type { StoredPuzzle } from './core.js';

export const CHESSCOM_DAILY_URL = 'https://api.chess.com/pub/puzzle';
export const CHESSCOM_RANDOM_URL = 'https://api.chess.com/pub/puzzle/random';

export type ChessComPuzzleKind = 'daily' | 'random';

export interface ParsedChessComPuzzle {
  readonly stored: StoredPuzzle;
  readonly meta: ChessComPuzzleMeta;
}

/** The UTC calendar date of an epoch, e.g. `2027-01-01`. */
export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Stable id of a day's daily puzzle, derived from its publish time. */
export function chessComDailyId(publishedAt: number): string {
  return `chesscom-daily-${utcDate(publishedAt)}`;
}

/** True when `value` is a real calendar date written as YYYY-MM-DD. */
export function isUtcDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  return parsed.toISOString().slice(0, 10) === value;
}

/** The metadata half of a stored Chess.com puzzle, for API responses. */
export function chessComMeta(stored: Readonly<StoredPuzzle>): ChessComPuzzleMeta {
  return {
    title: stored.title ?? '',
    url: stored.sourceUrl,
    publishTime: stored.publishedAt,
    imageUrl: stored.imageUrl
  };
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

function unreadable(kind: ChessComPuzzleKind, detail: string): UserError {
  return new UserError(`Chess.com's ${kind} puzzle could not be read: ${detail}`);
}

/**
 * Turn a Chess.com puzzle payload into the stored puzzle model. The PGN's
 * moves are the full solution starting with the solver's move (no opponent
 * setup move), so the stored `moves` are those UCI moves unchanged.
 */
export function parseChessComPuzzle(
  value: unknown,
  kind: ChessComPuzzleKind
): ParsedChessComPuzzle {
  if (!isRecord(value)) throw unreadable(kind, 'the response was not a puzzle.');

  const fen = typeof value.fen === 'string' ? value.fen.trim() : '';
  const pgn = typeof value.pgn === 'string' ? value.pgn : '';
  if (fen.length === 0 || pgn.trim().length === 0) {
    throw unreadable(kind, 'the position or solution was missing.');
  }
  if (!isFiniteNumber(value.publish_time)) {
    throw unreadable(kind, 'the publish time was missing.');
  }
  const publishedAt = value.publish_time * 1_000;

  let start: Chess;
  try {
    start = new Chess(fen);
  } catch {
    throw unreadable(kind, 'the position was not a valid FEN.');
  }
  const normalizedFen = start.fen();

  const reader = new Chess();
  try {
    reader.loadPgn(pgn, { strict: false });
  } catch {
    throw unreadable(kind, 'the solution was not a valid PGN.');
  }
  const headers = reader.getHeaders();
  const variant = headers.Variant?.trim().toLowerCase() ?? '';
  if (variant !== '' && variant !== 'standard' && variant !== 'chess') {
    throw unreadable(kind, `the ${variant || 'unknown'} variant is not supported.`);
  }
  const headerFen = headers.FEN?.trim() ?? '';
  if (headerFen.length > 0) {
    let matches = false;
    try {
      matches = new Chess(headerFen).fen() === normalizedFen;
    } catch {
      matches = false;
    }
    if (!matches) throw unreadable(kind, 'the PGN named a different position.');
  }

  const replay = new Chess(normalizedFen);
  const ucis: string[] = [];
  for (const san of reader.history()) {
    let move;
    try {
      move = replay.move(san);
    } catch {
      throw unreadable(kind, `the move ${san} is not legal from the position.`);
    }
    ucis.push(`${move.from}${move.to}${move.promotion ?? ''}`);
  }
  if (ucis.length === 0) throw unreadable(kind, 'the solution had no moves.');

  const url = httpUrl(value.url);
  const imageUrl = httpUrl(value.image);
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  // Chess.com has one daily puzzle per UTC date; a random past puzzle is the
  // daily puzzle of its own date, so both share the date-keyed id.
  const id = chessComDailyId(publishedAt);
  const stored: StoredPuzzle = {
    id,
    fen: normalizedFen,
    moves: ucis.join(' '),
    solver: start.turn() === 'w' ? 'white' : 'black',
    rating: 0,
    themes: '',
    openingTags: '',
    gameUrl: null,
    setupMove: null,
    source: 'chesscom',
    title: title.length > 0 ? title : null,
    publishedAt,
    imageUrl,
    sourceUrl: url,
    popularity: 0,
    plays: 0
  };
  return { stored, meta: chessComMeta(stored) };
}
