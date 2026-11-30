import { Chess, SQUARES } from 'chess.js';
import type { PieceSymbol, Square } from 'chess.js';

import { MATE_CP, accuracyFromWinDrop, winProbability } from '../shared/eval.js';
import { materialBalance } from '../shared/material.js';
import { bookForFens, deepestOpening, type OpeningBook } from '../shared/openings.js';
import {
  MOVE_QUALITIES,
  type Color,
  type GameStatus,
  type MoveQuality,
  type MoveRecord,
  type MoveReview,
  type ReviewSummary
} from '../shared/protocol.js';
import type { PositionEval, RawEngineLine } from '../engine/uci.js';

export interface ReviewInput {
  readonly gameId: string;
  readonly initialFen: string;
  readonly moves: readonly MoveRecord[];
  /** FEN before each move, plus the final position (length moves.length + 1). */
  readonly fens: readonly string[];
  /** One engine result per FEN. */
  readonly analyses: readonly PositionEval[];
  readonly finalStatus: GameStatus;
  readonly engineName: string;
  readonly depth: number;
  readonly durationMs: number;
  /** Opening book used to label theory moves; null/absent disables book labels. */
  readonly book?: OpeningBook | null;
  /** Identity of that book, recorded on the review so stale labels can be refreshed. */
  readonly bookKey?: string | null;
  readonly now?: number;
}

export const REVIEW_THRESHOLDS = {
  /** Win-probability drop thresholds, in percentage points. */
  excellent: 2,
  good: 5,
  inaccuracy: 10,
  mistake: 20,
  /** Only-move gap that upgrades the engine's top move to "great". */
  greatGap: 10,
  /** Material (in pawns) sacrificed for "brilliant". */
  brilliantSacrifice: 1,
  /** The mover must still have at least this win probability for "brilliant". */
  brilliantWinFloor: 50,
  /** A missed win: the mover was winning and stays clearly better afterwards. */
  missWinFloor: 80,
  missKeepFloor: 60,
  missDrop: 10,
  /** A "quick" mate is mate in at most this many plies (mate in 1 or 2 moves). */
  missQuickMatePlies: 3,
  /** Extra plies that turn a still-forced quick mate into a miss. */
  missMateDelay: 3
} as const;

export function emptyCounts(): Record<MoveQuality, number> {
  return {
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
}

function turnOf(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

function lineAt(analysis: PositionEval | undefined, multipv: number): RawEngineLine | undefined {
  if (!analysis) return undefined;
  return analysis.lines.find((line) => line.multipv === multipv);
}

/**
 * Convert a side-to-move engine score to White's point of view. The sign of a
 * mate score matters: positive means the side to move mates, negative means it
 * is being mated.
 */
export function lineCpWhite(line: RawEngineLine, fen: string): number {
  const sign = turnOf(fen) === 'white' ? 1 : -1;
  if (line.mate !== null) return sign * (line.mate > 0 ? MATE_CP : -MATE_CP);
  return sign * (line.cp ?? 0);
}

function evalCpWhite(analysis: PositionEval | undefined, fen: string): number {
  const best = lineAt(analysis, 1) ?? analysis?.lines[0];
  return best ? lineCpWhite(best, fen) : 0;
}

/**
 * Plies until the mover delivers a forced mate, or null when there is no forced
 * mate for the mover. Stockfish reports positive mate scores for the side to
 * move and negative scores when that side is being mated, in moves rather than
 * plies (mate 1 is one ply, mate 2 is three plies, and so on).
 */
function matePliesForMover(
  line: RawEngineLine | undefined,
  fen: string,
  mover: Color
): number | null {
  if (!line || line.mate === null) return null;
  const sideToMove = turnOf(fen);
  const mateForMover = sideToMove === mover ? line.mate : -line.mate;
  if (mateForMover <= 0) return null;
  return 2 * mateForMover - (sideToMove === mover ? 1 : 0);
}

function playedUci(move: Readonly<MoveRecord>): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

const SQUARE_SET = new Set<string>(SQUARES);

function isSquare(value: string): value is Square {
  return SQUARE_SET.has(value);
}

function promotionFromUci(value: string | undefined): PieceSymbol | undefined {
  const piece = value?.toLowerCase();
  if (piece === 'q' || piece === 'r' || piece === 'b' || piece === 'n') return piece;
  return undefined;
}

function moveFromUci(chess: Readonly<Chess>, uci: string): ReturnType<Chess['move']> | null {
  const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/ui.exec(uci);
  const from = match?.[1];
  const to = match?.[2];
  if (!from || !to || !isSquare(from) || !isSquare(to)) return null;
  try {
    return chess.move({ from, to, promotion: promotionFromUci(match[3]) });
  } catch {
    return null;
  }
}

function sanForUci(fen: string, uci: string): string | null {
  return moveFromUci(new Chess(fen), uci)?.san ?? null;
}

function fenAfterUci(fen: string, uci: string): string | null {
  return moveFromUci(new Chess(fen), uci)?.after ?? null;
}

/**
 * A "brilliant" move is the engine's top choice and gives up at least a pawn in
 * the engine's main line while the mover stays at or above 50% win probability.
 */
function isSacrifice(input: ReviewInput, index: number): boolean {
  const move = input.moves[index];
  const beforeFen = input.fens[index];
  const afterFen = input.fens[index + 1];
  if (!move || !beforeFen || !afterFen) return false;

  const reply = input.analyses[index + 1]?.bestMoveUci;
  if (!reply) return false;

  const replyFen = fenAfterUci(afterFen, reply);
  if (!replyFen) return false;

  const sign = move.color === 'white' ? 1 : -1;
  const before = sign * materialBalance(beforeFen);
  const afterReply = sign * materialBalance(replyFen);
  return before - afterReply >= REVIEW_THRESHOLDS.brilliantSacrifice;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return round1(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function qualityOrder(): readonly MoveQuality[] {
  return MOVE_QUALITIES;
}

/**
 * Turn a sequence of engine evaluations into the move labels, per-move accuracy,
 * side accuracy, and the white-POV evaluation graph used by the UI.
 */
export function buildReview(input: ReviewInput): ReviewSummary {
  const { fens, analyses, moves } = input;
  if (fens.length !== moves.length + 1 || analyses.length !== fens.length) {
    throw new Error('Review analysis does not match the game positions.');
  }

  const evalGraph = fens.map((fen, index) => {
    const last = index === fens.length - 1 && fens.length > 1;
    if (last && input.finalStatus.phase === 'checkmate') {
      return input.finalStatus.winner === 'white' ? MATE_CP : -MATE_CP;
    }
    if (last && (input.finalStatus.phase === 'draw' || input.finalStatus.phase === 'stalemate')) {
      return 0;
    }
    return evalCpWhite(analyses[index], fen);
  });

  const counts: Record<Color, Record<MoveQuality, number>> = {
    white: emptyCounts(),
    black: emptyCounts()
  };
  const accuracies: Record<Color, number[]> = { white: [], black: [] };
  const reviews: MoveReview[] = [];
  const bookPlies = input.book ? bookForFens(fens, input.book) : null;

  moves.forEach((move, index) => {
    const fen = fens[index] ?? input.initialFen;
    const analysis = analyses[index];
    const bestLine = lineAt(analysis, 1) ?? analysis?.lines[0];
    const secondLine = lineAt(analysis, 2);
    const bestMoveUci = analysis?.bestMoveUci ?? bestLine?.pv[0] ?? null;
    const isBest =
      bestMoveUci !== null && bestMoveUci.toLowerCase() === playedUci(move).toLowerCase();
    const legalMoves = new Chess(fen).moves().length;
    const forced = legalMoves <= 1;

    const beforeCp = evalGraph[index] ?? 0;
    const afterCp = evalGraph[index + 1] ?? beforeCp;
    const sign = move.color === 'white' ? 1 : -1;
    const beforeMover = sign * beforeCp;
    const afterMover = sign * afterCp;
    const cpLoss = Math.max(0, beforeMover - afterMover);
    const winBefore = winProbability(beforeMover);
    const winAfter = winProbability(afterMover);
    const winDrop = Math.max(0, winBefore - winAfter);
    const accuracy = accuracyFromWinDrop(winDrop);

    const gap =
      bestLine && secondLine
        ? winProbability(sign * lineCpWhite(bestLine, fen)) -
          winProbability(sign * lineCpWhite(secondLine, fen))
        : 0;

    const brilliant =
      isBest &&
      !forced &&
      winAfter >= REVIEW_THRESHOLDS.brilliantWinFloor &&
      isSacrifice(input, index);
    const missedMate =
      beforeMover >= MATE_CP - 100 && afterMover < MATE_CP - 100;

    const afterLine = lineAt(analyses[index + 1], 1) ?? analyses[index + 1]?.lines[0];
    const mateBeforePlies = matePliesForMover(bestLine, fen, move.color);
    // A final mating move has no search result for the resulting position.
    const afterCheckmate =
      index + 1 === fens.length - 1 &&
      input.finalStatus.phase === 'checkmate' &&
      input.finalStatus.winner === move.color;
    const mateAfterPlies = afterCheckmate
      ? 0
      : matePliesForMover(afterLine, fens[index + 1] ?? fen, move.color);

    // A miss keeps the mover clearly better: a forced mate was lost or a quick
    // mate was significantly delayed, or a winning advantage slipped without
    // becoming a throw-away blunder.
    const missedForcedMate =
      !isBest &&
      mateBeforePlies !== null &&
      mateAfterPlies === null &&
      winAfter >= REVIEW_THRESHOLDS.missKeepFloor;
    const delayedQuickMate =
      !isBest &&
      mateBeforePlies !== null &&
      mateBeforePlies <= REVIEW_THRESHOLDS.missQuickMatePlies &&
      mateAfterPlies !== null &&
      mateAfterPlies - mateBeforePlies >= REVIEW_THRESHOLDS.missMateDelay &&
      winAfter >= REVIEW_THRESHOLDS.missKeepFloor;
    const missedWinningAdvantage =
      !isBest &&
      mateBeforePlies === null &&
      winBefore >= REVIEW_THRESHOLDS.missWinFloor &&
      winAfter >= REVIEW_THRESHOLDS.missKeepFloor &&
      winDrop >= REVIEW_THRESHOLDS.missDrop;
    const miss = missedForcedMate || delayedQuickMate || missedWinningAdvantage;

    let quality: MoveQuality;
    if (forced) quality = 'forced';
    else if (miss) quality = 'miss';
    else if (!isBest && missedMate) quality = afterMover <= 0 ? 'blunder' : 'mistake';
    else if (brilliant) quality = 'brilliant';
    else if (isBest && gap >= REVIEW_THRESHOLDS.greatGap) quality = 'great';
    else if (isBest) quality = 'best';
    else if (winDrop < REVIEW_THRESHOLDS.excellent) quality = 'excellent';
    else if (winDrop < REVIEW_THRESHOLDS.good) quality = 'good';
    else if (winDrop < REVIEW_THRESHOLDS.inaccuracy) quality = 'inaccuracy';
    else if (winDrop < REVIEW_THRESHOLDS.mistake) quality = 'mistake';
    else quality = 'blunder';

    // Book moves keep the engine's verdict in `baseQuality` so the label can be
    // recomputed later (a new dataset, or a dataset that was unavailable).
    let baseQuality: MoveQuality | undefined;
    if (bookPlies?.[index]?.book && quality !== 'forced') {
      baseQuality = quality;
      quality = 'book';
    }

    counts[move.color][quality] += 1;
    accuracies[move.color].push(accuracy);

    reviews.push({
      ply: index + 1,
      color: move.color,
      san: move.san,
      uci: playedUci(move),
      quality,
      evalBeforeCp: beforeCp,
      evalAfterCp: afterCp,
      cpLoss,
      winBefore: round1(winBefore),
      winAfter: round1(winAfter),
      accuracy: round1(accuracy),
      bestMoveUci,
      bestMoveSan: bestMoveUci ? sanForUci(fen, bestMoveUci) : null,
      pv: bestLine?.pv ?? [],
      depth: bestLine?.depth ?? analysis?.depth ?? 0,
      opening: bookPlies?.[index]?.opening ?? null,
      ...(baseQuality ? { baseQuality } : {})
    });
  });

  return {
    version: 1,
    gameId: input.gameId,
    moveCount: moves.length,
    engineName: input.engineName,
    depth: input.depth,
    createdAt: input.now ?? Date.now(),
    durationMs: input.durationMs,
    accuracy: {
      white: average(accuracies.white),
      black: average(accuracies.black)
    },
    counts,
    evalGraph,
    moves: reviews,
    opening: bookPlies ? deepestOpening(bookPlies) : null,
    book: input.bookKey ?? null
  };
}

