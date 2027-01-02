import type { Color } from './protocol.js';

/** Positions with more pieces than this are outside the Syzygy tablebase. */
export const TABLEBASE_MAX_PIECES = 7;

/**
 * Lichess tablebase result category. The root category is from the side to
 * move's perspective; each move's category is from the opponent's side after
 * the move. A cursed win or blessed loss is a draw under the fifty-move rule.
 */
export type TablebaseCategory = 'win' | 'loss' | 'draw' | 'cursed-win' | 'blessed-loss';

/** One legal move from the probed position. */
export interface TablebaseMove {
  readonly uci: string;
  readonly san: string;
  /** Result for the opponent after this move. */
  readonly category: TablebaseCategory;
  readonly dtz: number | null;
  readonly dtm: number | null;
  readonly zeroing: boolean;
  readonly checkmate: boolean;
}

/** The tablebase verdict for one position. */
export interface TablebaseProbe {
  /** Normalised FEN that was probed. */
  readonly fen: string;
  readonly pieces: number;
  /** Verdict for the side to move. */
  readonly category: TablebaseCategory;
  readonly dtz: number | null;
  readonly dtm: number | null;
  readonly checkmate: boolean;
  readonly stalemate: boolean;
  readonly insufficientMaterial: boolean;
  readonly moves: readonly TablebaseMove[];
}

/** `GET /api/tablebase`: null when the position has more than seven pieces. */
export interface TablebaseResponse {
  readonly tablebase: TablebaseProbe | null;
  readonly reason?: string;
}

/** Count the piece placement letters in a FEN. */
export function pieceCount(fen: string): number {
  const placement = fen.trim().split(/\s+/u)[0] ?? '';
  return (placement.match(/[prnbqkPRNBQK]/gu) ?? []).length;
}

/** Side to move recorded in a FEN. */
export function tablebaseTurn(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/** Result for the side to move: a cursed win or blessed loss counts as a draw. */
export function sideToMoveOutcome(category: TablebaseCategory): 'win' | 'draw' | 'loss' {
  if (category === 'win') return 'win';
  if (category === 'loss') return 'loss';
  return 'draw';
}

/** Result for the player who made the move (the move's category is the opponent's). */
export function moveOutcome(category: TablebaseCategory): 'win' | 'draw' | 'loss' {
  if (category === 'loss') return 'win';
  if (category === 'win') return 'loss';
  return 'draw';
}

/** The winning colour from White's side, or null for a draw. */
export function tablebaseWinner(probe: Readonly<TablebaseProbe>, turn: Color): Color | null {
  const outcome = sideToMoveOutcome(probe.category);
  if (outcome === 'draw') return null;
  if (outcome === 'win') return turn;
  return turn === 'white' ? 'black' : 'white';
}
