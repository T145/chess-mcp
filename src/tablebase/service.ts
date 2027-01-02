/**
 * Endgame tablebase probe: win/draw/loss, DTZ, DTM, and the best moves for
 * positions with at most seven pieces, read from the public Lichess Syzygy
 * tablebase and cached per position.
 */
import { Chess } from 'chess.js';

import { UserError } from '../errors.js';
import type { FetchLike } from '../shared/fetch.js';
import { isFiniteNumber, isRecord } from '../shared/guards.js';
import { httpFetch } from '../shared/http.js';
import type { TablebaseCategory, TablebaseMove, TablebaseProbe } from '../shared/tablebase.js';
import { pieceCount, TABLEBASE_MAX_PIECES } from '../shared/tablebase.js';

const TABLEBASE_ENDPOINT = 'https://tablebase.lichess.ovh/standard';
const CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp; tablebase)';

export interface TablebaseServiceOptions {
  readonly fetchImpl?: FetchLike;
  readonly now?: () => number;
  readonly cacheTtlMs?: number;
}

/** The slice of the tablebase the HTTP API and MCP tool need (easy to fake). */
export interface TablebaseRoutes {
  probe(fen: string): Promise<TablebaseProbe | null>;
}

/** Normalise a FEN with chess.js, throwing a UserError when it is not valid. */
export function normaliseTablebaseFen(fen: string): string {
  const trimmed = fen.trim();
  try {
    return new Chess(trimmed).fen();
  } catch {
    throw new UserError(`"${trimmed}" is not a valid FEN.`);
  }
}

function parseCategory(value: unknown): TablebaseCategory | null {
  return value === 'win' ||
    value === 'loss' ||
    value === 'draw' ||
    value === 'cursed-win' ||
    value === 'blessed-loss'
    ? value
    : null;
}

function numberOrNull(value: unknown): number | null {
  return isFiniteNumber(value) ? Math.trunc(value) : null;
}

function parseMove(value: unknown): TablebaseMove | null {
  if (!isRecord(value)) return null;
  const { uci, san } = value;
  const category = parseCategory(value.category);
  if (typeof uci !== 'string' || typeof san !== 'string' || uci.length === 0 || san.length === 0) {
    return null;
  }
  if (category === null) return null;
  return {
    uci,
    san,
    category,
    dtz: numberOrNull(value.dtz),
    dtm: numberOrNull(value.dtm),
    zeroing: value.zeroing === true,
    checkmate: value.checkmate === true
  };
}

/** Winning moves first, then draws, then losses; shortest distance first within each. */
function moveRank(category: TablebaseCategory): number {
  if (category === 'loss') return 0;
  if (category === 'win') return 2;
  return 1;
}

function distance(value: number | null): number {
  return value === null ? Number.MAX_SAFE_INTEGER : Math.abs(value);
}

function compareMoves(left: Readonly<TablebaseMove>, right: Readonly<TablebaseMove>): number {
  return (
    moveRank(left.category) - moveRank(right.category) ||
    distance(left.dtz) - distance(right.dtz) ||
    distance(left.dtm) - distance(right.dtm) ||
    left.san.localeCompare(right.san)
  );
}

/** Parse the tablebase payload, or null when it is not a response we understand. */
export function parseTablebasePayload(
  fen: string,
  pieces: number,
  payload: unknown
): TablebaseProbe | null {
  if (!isRecord(payload)) return null;
  const category = parseCategory(payload.category);
  if (category === null) return null;
  const rawMoves = Array.isArray(payload.moves) ? payload.moves : [];
  const moves = rawMoves
    .map((value) => parseMove(value))
    .filter((move): move is TablebaseMove => move !== null)
    .toSorted(compareMoves);
  return {
    fen,
    pieces,
    category,
    dtz: numberOrNull(payload.dtz),
    dtm: numberOrNull(payload.dtm),
    checkmate: payload.checkmate === true,
    stalemate: payload.stalemate === true,
    insufficientMaterial: payload.insufficient_material === true,
    moves
  };
}

/** Reads the Lichess Syzygy tablebase, caching each probed position for a day. */
export class TablebaseService implements TablebaseRoutes {
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly cacheTtlMs: number;
  private readonly cache = new Map<
    string,
    { readonly fetchedAt: number; readonly probe: TablebaseProbe }
  >();

  constructor(options: Readonly<TablebaseServiceOptions> = {}) {
    this.fetchImpl = options.fetchImpl ?? httpFetch;
    this.now = options.now ?? (() => Date.now());
    this.cacheTtlMs = options.cacheTtlMs ?? CACHE_TTL_MS;
  }

  /** Probe a position, or null when it has more pieces than the tablebase covers. */
  async probe(fen: string): Promise<TablebaseProbe | null> {
    const normalized = normaliseTablebaseFen(fen);
    const pieces = pieceCount(normalized);
    if (pieces > TABLEBASE_MAX_PIECES) return null;

    const cached = this.cache.get(normalized);
    if (cached && this.now() - cached.fetchedAt < this.cacheTtlMs) return cached.probe;

    const query = new URLSearchParams({ fen: normalized });
    let response;
    try {
      response = await this.fetchImpl(`${TABLEBASE_ENDPOINT}?${query.toString()}`, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' }
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new UserError(`Could not reach the tablebase: ${detail}`);
    }
    if (!response.ok) {
      if (response.status === 400 || response.status === 404) {
        throw new UserError(
          `The tablebase cannot analyse "${normalized}": the position is invalid or impossible.`
        );
      }
      throw new UserError(`The tablebase answered HTTP ${response.status} for ${normalized}.`);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(await response.text());
    } catch {
      throw new UserError('The tablebase returned an unreadable response.');
    }
    const probe = parseTablebasePayload(normalized, pieces, payload);
    if (!probe) throw new UserError('The tablebase returned an unreadable response.');
    this.cache.set(normalized, { fetchedAt: this.now(), probe });
    return probe;
  }
}
