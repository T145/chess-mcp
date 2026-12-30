import { ID_PATTERN, isColor, isFiniteNumber, isRecord } from '../shared/guards.js';
import { MOVE_QUALITIES } from '../shared/protocol.js';
import type { MoveQuality, MoveReview, OpeningInfo, ReviewSummary } from '../shared/protocol.js';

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
    ingenious: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    tricky: 0,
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
  if (typeof gameId !== 'string' || !ID_PATTERN.test(gameId)) return null;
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
