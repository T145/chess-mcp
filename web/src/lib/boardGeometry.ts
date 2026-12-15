import { BOARD_CELLS } from '../../../src/shared/layout';

/** Chess.com draws the review badge centred at 95% / 5% of the destination square. */
const BADGE_SIZE_RATIO = 0.3;
const BADGE_X_RATIO = 0.95;
const BADGE_Y_RATIO = 0.05;

const SQUARE_NAME = /^[a-h][1-8]$/u;

export interface BadgePosition {
  /** Left edge, in board pixels. */
  readonly left: number;
  /** Top edge, in board pixels. */
  readonly top: number;
  /** Side of the badge, in board pixels. */
  readonly size: number;
}

/**
 * Where the move badge sits: over the destination square's top-right corner, the
 * way Chess.com draws it, and kept inside the board.
 *
 * Everything is a whole number of board pixels. Percentages of the board box
 * resolved to a badge a fraction of a pixel wider than it was tall, and a round
 * badge scaled by two slightly different fractions has visibly uneven edges
 * along its top. `boardPixels` therefore has to be a whole number of cells; the
 * board is fitted that way so a cell is always a whole pixel.
 */
export function badgePosition(
  orientation: 'white' | 'black',
  square: string,
  boardPixels: number
): BadgePosition | null {
  if (!SQUARE_NAME.test(square) || boardPixels <= 0) return null;

  const cell = boardPixels / BOARD_CELLS;
  const size = Math.max(1, Math.round(cell * BADGE_SIZE_RATIO));
  const file = (square.codePointAt(0) ?? 97) - 97;
  const rank = Number(square[1]) - 1;
  const column = orientation === 'white' ? file : BOARD_CELLS - 1 - file;
  const row = orientation === 'white' ? BOARD_CELLS - 1 - rank : rank;
  const clamp = (value: number): number =>
    Math.round(Math.max(0, Math.min(boardPixels - size, value)));

  return {
    left: clamp(column * cell + cell * BADGE_X_RATIO - size / 2),
    top: clamp(row * cell + cell * BADGE_Y_RATIO - size / 2),
    size
  };
}
