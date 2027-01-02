import type { MoveInput, MoveRecord } from '../../../src/shared/protocol';
import type { PuzzleMove } from '../../../src/shared/puzzles';

/** UCI string for a board move the puzzle attempt endpoint accepts. */
export function moveToUci(move: Readonly<MoveInput>): string {
  if (typeof move === 'string') return move;
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

/** Highlight record for the last move played, if any. */
export function toMoveRecord(
  move: Readonly<PuzzleMove> | null,
  color: 'white' | 'black'
): MoveRecord | null {
  return move ? { san: '', from: move.from, to: move.to, color } : null;
}
