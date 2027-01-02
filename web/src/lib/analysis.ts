import { Chess, DEFAULT_POSITION } from 'chess.js';

import type { PositionAnalysis } from '../../../src/shared/analysis';
import { analysisLineCp } from '../../../src/shared/analysis';
import { analysisMovetext, type SavedAnalysisMove } from '../../../src/shared/analysisLibrary';
import { MATE_CP } from '../../../src/shared/eval';
import { isStandardStart } from '../../../src/shared/openings';
import type { Color, MoveInput, MoveRecord } from '../../../src/shared/protocol';
import { bestLineMoves } from './review';

/** The standard initial position the analysis board starts from. */
export const ANALYSIS_START_FEN = DEFAULT_POSITION;

/** A position to show in the hover preview, with the move that reached it. */
export interface BoardPreview {
  readonly fen: string;
  readonly lastMove: MoveRecord;
}

/** Where the pointer was when it entered the hovered move, in viewport pixels. */
export interface PreviewPoint {
  readonly x: number;
  readonly y: number;
}

/** What a hoverable move calls to raise and lower the preview card. */
export interface PreviewHandlers {
  readonly show: (id: string, board: BoardPreview, point: PreviewPoint) => void;
  readonly hide: (id: string) => void;
}

/** A SAN move token; carries the position after the move when it can be previewed. */
export interface SanMoveToken {
  readonly san: string;
  readonly color: Color;
  readonly preview?: BoardPreview;
}

/** Turn an engine variation into numbered move tokens that can be previewed. */
export function variationTokens(fen: string, pv: readonly string[]): SanMoveToken[] {
  return bestLineMoves(fen, pv).map((move) => ({
    san: move.san,
    color: move.color,
    preview: {
      fen: move.fen,
      lastMove: {
        san: move.san,
        from: move.from,
        to: move.to,
        color: move.color,
        ...(move.promotion ? { promotion: move.promotion } : {})
      }
    }
  }));
}

/** One move played on the analysis board, with the position it reaches. */
export interface AnalysisMove {
  readonly san: string;
  readonly from: string;
  readonly to: string;
  readonly color: Color;
  readonly promotion?: string;
  readonly fen: string;
}

/** Play `input` from `fen` and record the move, or null when it is illegal. */
export function playMove(fen: string, input: Readonly<MoveInput>): AnalysisMove | null {
  try {
    const chess = new Chess(fen);
    const played = chess.move(input);
    return {
      san: played.san,
      from: played.from,
      to: played.to,
      color: played.color === 'w' ? 'white' : 'black',
      ...(played.promotion ? { promotion: played.promotion } : {}),
      fen: chess.fen()
    };
  } catch {
    return null;
  }
}

/** Replay SAN moves from `startFen`; stops at the first move that is not legal. */
export function replayMoves(
  startFen: string,
  moves: readonly { readonly san: string }[]
): AnalysisMove[] {
  const history: AnalysisMove[] = [];
  let fen = startFen;
  for (const move of moves) {
    const next = playMove(fen, move.san);
    if (!next) break;
    history.push(next);
    fen = next.fen;
  }
  return history;
}

/** The FEN at `ply` in a line (0 = start, length = current position). */
export function positionFen(
  startFen: string,
  history: readonly AnalysisMove[],
  ply: number
): string {
  if (ply <= 0) return startFen;
  return history[Math.min(ply, history.length) - 1]?.fen ?? startFen;
}

/** The saved-analysis move list for an analysis-board line. */
export function savedAnalysisMoves(moves: readonly AnalysisMove[]): SavedAnalysisMove[] {
  return moves.map((move) => ({
    uci: `${move.from}${move.to}${move.promotion ?? ''}`,
    san: move.san
  }));
}

/** Replay UCI moves from `startFen`; stops at the first move that is not legal. */
export function replayUciMoves(
  startFen: string,
  moves: readonly { readonly uci: string }[]
): AnalysisMove[] {
  const history: AnalysisMove[] = [];
  let fen = startFen;
  for (const move of moves) {
    const input = parseUciMove(move.uci);
    if (input === null) break;
    const next = playMove(fen, input);
    if (!next) break;
    history.push(next);
    fen = next.fen;
  }
  return history;
}

/**
 * Copyable PGN for the line. Standard starts carry just the movetext; a custom
 * starting FEN keeps the SetUp/FEN headers so the PGN replays from that position.
 */
export function analysisPgn(startFen: string, moves: readonly AnalysisMove[]): string {
  const movetext = analysisMovetext({ startFen, moves: savedAnalysisMoves(moves) });
  if (isStandardStart(startFen)) return movetext;
  return `[SetUp "1"]\n[FEN "${startFen}"]\n\n${movetext}`;
}

/** Parse a UCI move from a book or engine line into board input, or null. */
export function parseUciMove(uci: string): MoveInput | null {
  const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/u.exec(uci);
  const from = match?.[1];
  const to = match?.[2];
  if (!from || !to) return null;
  const promotion = match[3];
  if (promotion === 'q' || promotion === 'r' || promotion === 'b' || promotion === 'n') {
    return { from, to, promotion };
  }
  return { from, to };
}

/** First move of the engine's best line as a from/to arrow, or null. */
export function engineArrow(
  analysis: Readonly<PositionAnalysis> | null
): { readonly from: string; readonly to: string } | null {
  const move = parseUciMove(analysis?.lines[0]?.pv[0] ?? '');
  if (move === null || typeof move === 'string') return null;
  return { from: move.from, to: move.to };
}

/**
 * White-POV evaluation for the position: the best line's score, or the result
 * of a position that is already decided.
 */
export function positionEvalCp(analysis: Readonly<PositionAnalysis> | null): number | null {
  if (!analysis) return null;
  if (analysis.finished === 'checkmate') return analysis.turn === 'white' ? -MATE_CP : MATE_CP;
  if (analysis.finished !== null) return 0;
  const line = analysis.lines[0];
  return line ? analysisLineCp(line, analysis.turn) : null;
}

/** Side to move in a FEN. */
export function fenTurn(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}
