import type { GameSnapshot, SeatState } from './game.js';
import { ID_PATTERN, isColor, isFiniteNumber, isRecord } from './shared/guards.js';
import type {
  BotSeatInfo,
  Color,
  GameClock,
  GamePhase,
  GameStatus,
  MoveClocks,
  MoveRecord,
  SeatKind,
  TimeControlCategory
} from './shared/protocol.js';

const SNAPSHOT_VERSION = 1;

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
  const { kind, name, tokenHash, profileId, rating, bot } = value;
  if (!isSeatKind(kind) || typeof name !== 'string') return null;
  if (tokenHash !== undefined && typeof tokenHash !== 'string') return null;
  if (profileId !== undefined && (typeof profileId !== 'string' || !ID_PATTERN.test(profileId))) {
    return null;
  }
  if (rating !== undefined && (!isFiniteNumber(rating) || rating <= 0)) return null;

  const parsedBot = bot === undefined ? null : parseBotSeat(bot);
  if (bot !== undefined && parsedBot === null) return null;

  return {
    kind,
    name,
    ...(typeof tokenHash === 'string' ? { tokenHash } : {}),
    ...(typeof profileId === 'string' ? { profileId } : {}),
    ...(isFiniteNumber(rating) ? { rating } : {}),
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
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return null;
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
