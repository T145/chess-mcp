import path from 'node:path';

import { openDatabase, type SqliteDatabase } from './database.js';
import type { GameSnapshot, SeatState } from './game.js';
import { MOVE_QUALITIES } from './shared/protocol.js';
import type {
  BotSeatInfo,
  Color,
  GameClock,
  GamePhase,
  GameStatus,
  MoveClocks,
  MoveQuality,
  MoveRecord,
  MoveReview,
  OpeningInfo,
  ReviewSummary,
  SeatKind,
  TimeControlCategory
} from './shared/protocol.js';

// Re-exported so existing callers keep importing it from storage, while tools
// that only need the path can import the dependency-free module directly.
export { resolveDataDir } from './shared/paths.js';
export type { DataDirOptions } from './shared/paths.js';

const SNAPSHOT_VERSION = 1;
const SAFE_ID = /^[\w-]{1,64}$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isColor(value: unknown): value is Color {
  return value === 'white' || value === 'black';
}

function isSeatKind(value: unknown): value is SeatKind {
  return value === 'human' || value === 'llm' || value === 'bot' || value === 'open';
}

function isPhase(value: unknown): value is GamePhase {
  return (
    value === 'playing' ||
    value === 'checkmate' ||
    value === 'stalemate' ||
    value === 'draw' ||
    value === 'resigned' ||
    value === 'timeout'
  );
}

function isTimeControlCategory(value: unknown): value is TimeControlCategory {
  return value === 'bullet' || value === 'blitz' || value === 'rapid' || value === 'daily';
}

/** Returns null for a missing or malformed clock; the game then loads untimed. */
function parseClock(value: unknown): GameClock | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return null;

  const { category, label, baseMs, incrementMs, bankCapMs, whiteMs, blackMs, turn, turnStartedAt } =
    value;
  if (!isTimeControlCategory(category) || typeof label !== 'string') return null;
  if (!isColor(turn)) return null;
  if (!isFiniteNumber(baseMs) || !isFiniteNumber(incrementMs)) return null;
  if (!isFiniteNumber(whiteMs) || !isFiniteNumber(blackMs)) return null;
  if (bankCapMs !== undefined && bankCapMs !== null && !isFiniteNumber(bankCapMs)) return null;
  if (turnStartedAt !== null && turnStartedAt !== undefined && !isFiniteNumber(turnStartedAt)) {
    return null;
  }

  return {
    category,
    label,
    baseMs,
    incrementMs,
    ...(isFiniteNumber(bankCapMs) ? { bankCapMs } : {}),
    whiteMs,
    blackMs,
    turn,
    turnStartedAt: isFiniteNumber(turnStartedAt) ? turnStartedAt : null
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Validate the private bot half of a seat; null when it is malformed. */
function parseBotSeat(value: unknown): BotSeatInfo | null {
  if (!isRecord(value)) return null;
  const { presetId, rating, seed } = value;
  if (typeof presetId !== 'string' || presetId.length === 0 || presetId.length > 40) return null;
  if (!isFiniteNumber(rating) || rating < 0) return null;
  if (!isFiniteNumber(seed) || !Number.isInteger(seed) || seed < 0) return null;
  return { presetId, rating, seed };
}

function parseSeat(value: unknown): SeatState | null {
  if (!isRecord(value)) return null;
  const { kind, name, tokenHash, profileId, bot } = value;
  if (!isSeatKind(kind) || typeof name !== 'string') return null;
  if (tokenHash !== undefined && typeof tokenHash !== 'string') return null;
  if (profileId !== undefined && (typeof profileId !== 'string' || !SAFE_ID.test(profileId))) {
    return null;
  }

  const parsedBot = bot === undefined ? null : parseBotSeat(bot);
  if (bot !== undefined && parsedBot === null) return null;

  return {
    kind,
    name,
    ...(typeof tokenHash === 'string' ? { tokenHash } : {}),
    ...(typeof profileId === 'string' ? { profileId } : {}),
    ...(parsedBot ? { bot: parsedBot } : {})
  };
}

function parseMoveClocks(value: unknown): MoveClocks | null {
  if (!isRecord(value)) return null;
  const { whiteMs, blackMs } = value;
  if (!isFiniteNumber(whiteMs) || !isFiniteNumber(blackMs)) return null;
  return { whiteMs, blackMs };
}

function parseMove(value: unknown): MoveRecord | null {
  if (!isRecord(value)) return null;
  const { san, from, to, color, promotion, clocks, note } = value;
  if (
    typeof san !== 'string' ||
    typeof from !== 'string' ||
    typeof to !== 'string' ||
    !isColor(color)
  ) {
    return null;
  }
  if (promotion !== undefined && typeof promotion !== 'string') return null;
  if (note !== undefined && typeof note !== 'string') return null;

  let parsedClocks: MoveClocks | undefined;
  if (clocks !== undefined) {
    const parsed = parseMoveClocks(clocks);
    if (!parsed) return null;
    parsedClocks = parsed;
  }

  return {
    san,
    from,
    to,
    color,
    ...(typeof promotion === 'string' ? { promotion } : {}),
    ...(parsedClocks ? { clocks: parsedClocks } : {}),
    ...(typeof note === 'string' && note.length > 0 ? { note } : {})
  };
}

function parseStatus(value: unknown): GameStatus | null {
  if (!isRecord(value)) return null;
  const { phase, winner, reason } = value;
  if (!isPhase(phase) || typeof reason !== 'string') return null;
  if (winner !== null && !isColor(winner)) return null;
  return { phase, winner, reason };
}

/**
 * Validate untrusted JSON (read from disk) before it becomes a GameSnapshot.
 * Returns null when the shape is not recognized so corrupt files are skipped.
 */
export function parseSnapshot(value: unknown): GameSnapshot | null {
  if (!isRecord(value)) return null;

  const { version, id, initialFen, seats, moves, status, drawOffer, clock, createdAt, updatedAt } =
    value;

  if (version !== SNAPSHOT_VERSION) return null;
  if (typeof id !== 'string' || !SAFE_ID.test(id)) return null;
  if (typeof initialFen !== 'string' || !isRecord(seats) || !Array.isArray(moves)) return null;

  const white = parseSeat(seats.white);
  const black = parseSeat(seats.black);
  const parsedStatus = parseStatus(status);
  if (!white || !black || !parsedStatus) return null;

  let parsedDrawOffer: Color | null = null;
  if (drawOffer !== null) {
    if (!isColor(drawOffer)) return null;
    parsedDrawOffer = drawOffer;
  }

  if (!isFiniteNumber(createdAt) || !isFiniteNumber(updatedAt)) return null;

  const parsedMoves: MoveRecord[] = [];
  for (const raw of moves) {
    const move = parseMove(raw);
    if (!move) return null;
    parsedMoves.push(move);
  }

  return {
    version: SNAPSHOT_VERSION,
    id,
    initialFen,
    seats: { white, black },
    moves: parsedMoves,
    status: parsedStatus,
    drawOffer: parsedDrawOffer,
    clock: parseClock(clock),
    createdAt,
    updatedAt
  };
}

function isMoveQuality(value: unknown): value is MoveQuality {
  return typeof value === 'string' && (MOVE_QUALITIES as readonly string[]).includes(value);
}

/**
 * Tolerant opening parser: absent becomes null (older reviews), but a present
 * value with the wrong shape invalidates the file.
 */
function parseOpeningInfo(value: unknown): OpeningInfo | null | false {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) return false;
  const { eco, name } = value;
  if (typeof eco !== 'string' || typeof name !== 'string') return false;
  return { eco, name };
}

function parseMoveReview(value: unknown): MoveReview | null {
  if (!isRecord(value)) return null;
  const {
    ply,
    color,
    san,
    uci,
    quality,
    evalBeforeCp,
    evalAfterCp,
    cpLoss,
    winBefore,
    winAfter,
    accuracy,
    bestMoveUci,
    bestMoveSan,
    pv,
    depth,
    opening,
    baseQuality
  } = value;

  if (!isFiniteNumber(ply) || !Number.isInteger(ply) || ply < 1) return null;
  if (!isColor(color) || !isMoveQuality(quality)) return null;
  if (typeof san !== 'string' || typeof uci !== 'string') return null;
  if (
    !isFiniteNumber(evalBeforeCp) ||
    !isFiniteNumber(evalAfterCp) ||
    !isFiniteNumber(cpLoss) ||
    !isFiniteNumber(winBefore) ||
    !isFiniteNumber(winAfter) ||
    !isFiniteNumber(accuracy) ||
    !isFiniteNumber(depth)
  ) {
    return null;
  }
  if (bestMoveUci !== null && typeof bestMoveUci !== 'string') return null;
  if (bestMoveSan !== null && typeof bestMoveSan !== 'string') return null;
  if (!Array.isArray(pv) || !pv.every((entry) => typeof entry === 'string')) return null;

  const parsedOpening = parseOpeningInfo(opening);
  if (parsedOpening === false) return null;
  if (baseQuality !== undefined && !isMoveQuality(baseQuality)) return null;

  return {
    ply,
    color,
    san,
    uci,
    quality,
    evalBeforeCp,
    evalAfterCp,
    cpLoss,
    winBefore,
    winAfter,
    accuracy,
    bestMoveUci,
    bestMoveSan,
    pv,
    depth,
    opening: parsedOpening,
    ...(isMoveQuality(baseQuality) ? { baseQuality } : {})
  };
}

function parseQualityCounts(value: unknown): Record<MoveQuality, number> | null {
  if (!isRecord(value)) return null;
  const counts: Record<MoveQuality, number> = {
    book: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
    forced: 0
  };
  for (const quality of MOVE_QUALITIES) {
    const count = value[quality];
    // Reviews saved before a label existed simply do not have its key.
    if (count === undefined) {
      counts[quality] = 0;
      continue;
    }
    if (!isFiniteNumber(count) || count < 0 || !Number.isInteger(count)) return null;
    counts[quality] = count;
  }
  return counts;
}

/** Validate a review file read from disk; returns null for anything malformed. */
export function parseReviewSummary(value: unknown): ReviewSummary | null {
  if (!isRecord(value)) return null;

  const {
    version,
    classifier,
    gameId,
    moveCount,
    engineName,
    depth,
    createdAt,
    durationMs,
    accuracy,
    counts,
    evalGraph,
    moves,
    opening,
    book
  } = value;

  if (version !== 1) return null;
  if (classifier !== undefined && !isFiniteNumber(classifier)) return null;
  if (typeof gameId !== 'string' || !SAFE_ID.test(gameId)) return null;
  if (!isFiniteNumber(moveCount) || !Number.isInteger(moveCount) || moveCount < 0) return null;
  if (typeof engineName !== 'string') return null;
  if (!isFiniteNumber(depth) || !isFiniteNumber(createdAt) || !isFiniteNumber(durationMs)) {
    return null;
  }
  if (!isRecord(accuracy)) return null;
  const whiteAccuracy = accuracy.white;
  const blackAccuracy = accuracy.black;
  if (!isFiniteNumber(whiteAccuracy) || !isFiniteNumber(blackAccuracy)) return null;

  if (!isRecord(counts)) return null;
  const whiteCounts = parseQualityCounts(counts.white);
  const blackCounts = parseQualityCounts(counts.black);
  if (!whiteCounts || !blackCounts) return null;

  if (!Array.isArray(evalGraph) || !evalGraph.every((entry) => isFiniteNumber(entry))) {
    return null;
  }
  if (evalGraph.length !== moveCount + 1) return null;

  if (!Array.isArray(moves)) return null;
  const parsedMoves: MoveReview[] = [];
  for (const raw of moves) {
    const move = parseMoveReview(raw);
    if (!move) return null;
    parsedMoves.push(move);
  }
  if (parsedMoves.length !== moveCount) return null;

  const parsedOpening = parseOpeningInfo(opening);
  if (parsedOpening === false) return null;
  if (book !== undefined && book !== null && typeof book !== 'string') return null;

  return {
    version: 1,
    ...(isFiniteNumber(classifier) ? { classifier } : {}),
    gameId,
    moveCount,
    engineName,
    depth,
    createdAt,
    durationMs,
    accuracy: { white: whiteAccuracy, black: blackAccuracy },
    counts: { white: whiteCounts, black: blackCounts },
    evalGraph,
    moves: parsedMoves,
    opening: parsedOpening,
    book: typeof book === 'string' ? book : null
  };
}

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
        .run(
          review.gameId,
          JSON.stringify(review),
          review.createdAt,
          review.createdAt
        );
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

