import { mateScore } from './eval.js';
import type { Color } from './protocol.js';

/** A score line reported by the engine, still from the side-to-move's POV. */
export interface RawEngineLine {
  readonly multipv: number;
  readonly cp: number | null;
  readonly mate: number | null;
  readonly pv: readonly string[];
  readonly depth: number;
  readonly bound: boolean;
}

/** What one search produced: the chosen move and the MultiPV lines it found. */
export interface PositionEval {
  readonly bestMoveUci: string | null;
  readonly lines: readonly RawEngineLine[];
  readonly depth: number;
}

/**
 * One engine line for a position, still scored from the side to move's point of
 * view as UCI reports it. The client converts to White's side for display.
 */
export interface AnalysisLine {
  /** Rank of the line in the engine's MultiPV list, 1 = best. */
  readonly multipv: number;
  /** Centipawns for the side to move; null for a mate score. */
  readonly cp: number | null;
  /** Moves to mate for the side to move (negative when mated); null otherwise. */
  readonly mate: number | null;
  /** Principal variation in UCI coordinate moves. */
  readonly pv: readonly string[];
}

/** Why a position cannot be searched: the game is already decided. */
export type FinishedPosition = 'checkmate' | 'stalemate' | 'draw';

/**
 * The engine's verdict on one position. `POST /api/analysis` streams these as
 * NDJSON lines, one per depth step, so the board deepens while it is viewed.
 */
export interface PositionAnalysis {
  /** Normalised FEN that was searched (or recognised as finished). */
  readonly fen: string;
  /** Side to move in that position; scores in `lines` are from this side. */
  readonly turn: Color;
  readonly engineName: string;
  /** Depth the deepest line reached; 0 when no search ran. */
  readonly depth: number;
  /** Set when the position is already over, in which case `lines` is empty. */
  readonly finished: FinishedPosition | null;
  readonly lines: readonly AnalysisLine[];
}

export interface AnalysisRequest {
  readonly fen: string;
  readonly depth?: number;
  readonly multipv?: number;
}

export interface AnalysisResponse {
  readonly analysis: PositionAnalysis;
}

/**
 * White-POV centipawns for an engine line: mate scores sit in the ±MATE_CP
 * window with the distance below the sentinel, the same encoding reviews use.
 */
export function analysisLineCp(line: Readonly<AnalysisLine>, turn: Color): number | null {
  if (line.mate !== null) {
    const whiteMates = turn === 'white' ? line.mate > 0 : line.mate < 0;
    return mateScore(Math.abs(line.mate), whiteMates);
  }
  if (line.cp === null) return null;
  return turn === 'white' ? line.cp : -line.cp;
}
