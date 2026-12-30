import { Chess } from 'chess.js';

import type { PositionAnalysis, PositionEval } from '../../../src/shared/analysis';
import { buildReview } from '../../../src/shared/classify';
import type { Color, GameStatus, MoveQuality, MoveRecord } from '../../../src/shared/protocol';

/** A played move's verdict, labelled the same way game review labels it. */
export interface MoveClassification {
  readonly quality: MoveQuality;
  readonly san: string;
  /** White-POV centipawns before and after the move (mate scores encoded). */
  readonly evalBeforeCp: number;
  readonly evalAfterCp: number;
  /** The engine's choice instead, when the played move was not it. */
  readonly bestMoveSan: string | null;
}

/** Convert a board analysis snapshot into the engine-result shape the classifier reads. */
export function toPositionEval(analysis: Readonly<PositionAnalysis>): PositionEval {
  return {
    bestMoveUci: analysis.lines[0]?.pv[0] ?? null,
    lines: analysis.lines.map((line) => ({
      multipv: line.multipv,
      cp: line.cp,
      mate: line.mate,
      pv: [...line.pv],
      depth: analysis.depth,
      bound: false
    })),
    depth: analysis.depth
  };
}

/** Game status after the move, from the mover's side of the board. */
function statusAfter(fen: string, mover: Color): GameStatus {
  const board = new Chess(fen);
  if (board.isCheckmate()) return { phase: 'checkmate', winner: mover, reason: 'Checkmate' };
  if (board.isStalemate()) return { phase: 'stalemate', winner: null, reason: 'Stalemate' };
  if (board.isDraw()) return { phase: 'draw', winner: null, reason: 'Draw' };
  return { phase: 'playing', winner: null, reason: '' };
}

interface ClassifyPlayedMoveInput {
  readonly move: MoveRecord;
  readonly beforeFen: string;
  readonly afterFen: string;
  /** Engine verdict on the position before the move; null when none had arrived. */
  readonly before: Readonly<PositionAnalysis> | null;
  readonly after: Readonly<PositionAnalysis>;
}

/**
 * Classify the move that led to `afterFen` with the same rules game review
 * uses. Returns null when the before position had no engine lines to compare
 * against, so a move played before analysis started is left unlabelled.
 */
export function classifyPlayedMove(
  input: Readonly<ClassifyPlayedMoveInput>
): MoveClassification | null {
  const before = input.before;
  if (before === null || before.lines.length === 0) return null;

  const review = buildReview({
    gameId: 'analysis',
    initialFen: input.beforeFen,
    moves: [input.move],
    fens: [input.beforeFen, input.afterFen],
    analyses: [toPositionEval(before), toPositionEval(input.after)],
    finalStatus: statusAfter(input.afterFen, input.move.color),
    engineName: input.after.engineName,
    depth: Math.min(before.depth, input.after.depth),
    durationMs: 0,
    book: null,
    bookKey: null
  });
  const move = review.moves[0];
  if (!move) return null;

  return {
    quality: move.quality,
    san: move.san,
    evalBeforeCp: move.evalBeforeCp,
    evalAfterCp: move.evalAfterCp,
    bestMoveSan: move.bestMoveSan
  };
}

/**
 * Apply the book label when the move stayed in theory — the same rule game
 * review uses, where a book move keeps the engine's verdict in `baseQuality`.
 * The book can arrive after the verdict, so this runs at display time.
 */
export function withBookVerdict(
  classification: MoveClassification | null,
  bookMove: boolean
): MoveClassification | null {
  if (classification === null) return null;
  if (!bookMove || classification.quality === 'forced' || classification.quality === 'book') {
    return classification;
  }
  return { ...classification, quality: 'book' };
}

/** How each move verdict reads after the move's SAN, Chess.com-style. */
const QUALITY_PHRASES: Readonly<Record<MoveQuality, string>> = {
  book: 'is a book move',
  ingenious: 'is ingenious',
  brilliant: 'is brilliant',
  great: 'is a great move',
  best: 'is best',
  excellent: 'is excellent',
  tricky: 'is tricky',
  good: 'is a good move',
  inaccuracy: 'is an inaccuracy',
  mistake: 'is a mistake',
  miss: 'is a miss',
  blunder: 'is a blunder',
  forced: 'is forced'
};

/** The verdict as a sentence, in the analysis board's voice: "d4 is a book move". */
export function classificationSentence(san: string, quality: MoveQuality): string {
  return `${san} ${QUALITY_PHRASES[quality]}`;
}
