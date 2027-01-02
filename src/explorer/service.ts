/**
 * Game explorer: move statistics and notable games for a position, read from
 * the public Lichess masters opening explorer and cached per position.
 */
import { Chess } from 'chess.js';

import { UserError } from '../errors.js';
import type { FetchLike } from '../shared/fetch.js';
import type {
  ExplorerGame,
  ExplorerMove,
  ExplorerOpening,
  ExplorerPosition
} from '../shared/explorer.js';
import { explorerMove } from '../shared/explorer.js';
import { isFiniteNumber, isRecord } from '../shared/guards.js';
import { httpFetch } from '../shared/http.js';

const EXPLORER_ENDPOINT = 'https://explorer.lichess.ovh/masters';
const TOP_GAMES = 5;
const TOP_MOVES = 12;
const CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp; game-explorer)';

export interface ExplorerServiceOptions {
  readonly fetchImpl?: FetchLike;
  readonly now?: () => number;
  readonly cacheTtlMs?: number;
}

/** The slice of the explorer the HTTP API needs (easy to fake in tests). */
export interface ExplorerRoutes {
  masters(fen: string): Promise<ExplorerPosition>;
}

/** Normalise a FEN with chess.js, throwing a UserError when it is not valid. */
export function normaliseExplorerFen(fen: string): string {
  const trimmed = fen.trim();
  try {
    return new Chess(trimmed).fen();
  } catch {
    throw new UserError(`"${trimmed}" is not a valid FEN.`);
  }
}

function count(value: unknown): number {
  return isFiniteNumber(value) && value >= 0 ? Math.trunc(value) : 0;
}

function parseOpening(value: unknown): ExplorerOpening | null {
  if (!isRecord(value)) return null;
  const { eco, name } = value;
  if (typeof eco !== 'string' || typeof name !== 'string') return null;
  const cleanEco = eco.trim();
  const cleanName = name.trim();
  return cleanEco.length > 0 && cleanName.length > 0 ? { eco: cleanEco, name: cleanName } : null;
}

function parseMove(value: unknown): ExplorerMove | null {
  if (!isRecord(value)) return null;
  const { uci, san } = value;
  if (typeof uci !== 'string' || typeof san !== 'string' || uci.length === 0 || san.length === 0) {
    return null;
  }
  return explorerMove({
    uci,
    san,
    white: count(value.white),
    draws: count(value.draws),
    black: count(value.black),
    averageRating: isFiniteNumber(value.averageRating) ? Math.round(value.averageRating) : null
  });
}

function parsePlayer(
  value: unknown
): { readonly name: string; readonly rating: number | null } | null {
  if (!isRecord(value) || typeof value.name !== 'string' || value.name.trim().length === 0) {
    return null;
  }
  return {
    name: value.name.trim(),
    rating: isFiniteNumber(value.rating) ? Math.round(value.rating) : null
  };
}

function parseGame(value: unknown): ExplorerGame | null {
  if (!isRecord(value)) return null;
  const id = typeof value.id === 'string' ? value.id : '';
  const uci = typeof value.uci === 'string' ? value.uci : '';
  const white = parsePlayer(value.white);
  const black = parsePlayer(value.black);
  if (id.length === 0 || uci.length === 0 || white === null || black === null) return null;
  const winner = value.winner === 'white' || value.winner === 'black' ? value.winner : null;
  const month = typeof value.month === 'string' && value.month.length > 0 ? value.month : null;
  return {
    id,
    uci,
    whiteName: white.name,
    whiteRating: white.rating,
    blackName: black.name,
    blackRating: black.rating,
    winner,
    year: isFiniteNumber(value.year) ? Math.trunc(value.year) : null,
    month
  };
}

/** Parse the masters-explorer payload, or null when it is not a JSON object. */
export function parseMastersPayload(fen: string, payload: unknown): ExplorerPosition | null {
  if (!isRecord(payload)) return null;
  const rawMoves = Array.isArray(payload.moves) ? payload.moves : [];
  const rawGames = Array.isArray(payload.topGames) ? payload.topGames : [];
  const moves = rawMoves
    .map((value) => parseMove(value))
    .filter((move): move is ExplorerMove => move !== null)
    .toSorted((left, right) => right.games - left.games);
  const topGames = rawGames
    .map((value) => parseGame(value))
    .filter((game): game is ExplorerGame => game !== null);
  const topTotal = count(payload.white) + count(payload.draws) + count(payload.black);
  const moveTotal = moves.reduce((sum, move) => sum + move.games, 0);
  return {
    fen,
    source: 'masters',
    opening: parseOpening(payload.opening),
    totalGames: topTotal > 0 ? topTotal : moveTotal,
    moves,
    topGames
  };
}

/** Reads the Lichess masters opening explorer, caching each position for a day. */
export class ExplorerService implements ExplorerRoutes {
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly cacheTtlMs: number;
  private readonly cache = new Map<
    string,
    { readonly fetchedAt: number; readonly position: ExplorerPosition }
  >();

  constructor(options: Readonly<ExplorerServiceOptions> = {}) {
    this.fetchImpl = options.fetchImpl ?? httpFetch;
    this.now = options.now ?? (() => Date.now());
    this.cacheTtlMs = options.cacheTtlMs ?? CACHE_TTL_MS;
  }

  async masters(fen: string): Promise<ExplorerPosition> {
    const normalized = normaliseExplorerFen(fen);
    const cached = this.cache.get(normalized);
    if (cached && this.now() - cached.fetchedAt < this.cacheTtlMs) return cached.position;

    const query = new URLSearchParams({
      fen: normalized,
      topGames: String(TOP_GAMES),
      moves: String(TOP_MOVES)
    });
    let response;
    try {
      response = await this.fetchImpl(`${EXPLORER_ENDPOINT}?${query.toString()}`, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' }
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new UserError(`Could not reach the game explorer: ${detail}`);
    }
    if (!response.ok) {
      throw new UserError(`The game explorer answered HTTP ${response.status} for ${normalized}.`);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(await response.text());
    } catch {
      throw new UserError('The game explorer returned an unreadable response.');
    }
    const position = parseMastersPayload(normalized, payload);
    if (!position) throw new UserError('The game explorer returned an unreadable response.');
    this.cache.set(normalized, { fetchedAt: this.now(), position });
    return position;
  }
}
