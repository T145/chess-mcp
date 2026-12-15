import { BOARD_CELLS } from '../../../src/shared/layout';

/** Chess.com draws the review badge centred at 95% / 5% of the destination square. */
const BADGE_SIZE_RATIO = 0.3;
const BADGE_X_RATIO = 0.95;
const BADGE_Y_RATIO = 0.05;

const SQUARE_NAME = /^[a-h][1-8]$/u;

export interface BadgePosition {
  /** Left edge, in CSS pixels. */
  readonly left: number;
  /** Top edge, in CSS pixels. */
  readonly top: number;
  /** Side of the badge, in CSS pixels. */
  readonly size: number;
}

/**
 * Where the move badge sits: over the destination square's top-right corner, the
 * way Chess.com draws it, and kept inside the board.
 *
 * The maths runs in device pixels and converts back to CSS, so the circle is
 * rasterised across a whole number of physical pixels at a whole-pixel offset.
 * Otherwise — on a 125% display, say — the badge would be 32.5 px wide, half a
 * pixel off the grid, and its top arc would come out lopsided: a flattened top
 * and a soft bottom. `boardPixels` is the board's CSS width, which `fitSquare`
 * has already fitted to whole device pixels per cell.
 */
export function badgePosition(
  orientation: 'white' | 'black',
  square: string,
  boardPixels: number,
  devicePixelRatio = 1
): BadgePosition | null {
  if (!SQUARE_NAME.test(square) || boardPixels <= 0) return null;

  const ratio = devicePixelRatio > 0 ? devicePixelRatio : 1;
  const cell = (boardPixels * ratio) / BOARD_CELLS;
  const size = Math.max(2, Math.round(cell * BADGE_SIZE_RATIO));
  const file = (square.codePointAt(0) ?? 97) - 97;
  const rank = Number(square[1]) - 1;
  const column = orientation === 'white' ? file : BOARD_CELLS - 1 - file;
  const row = orientation === 'white' ? BOARD_CELLS - 1 - rank : rank;
  const clamp = (value: number): number =>
    Math.round(Math.max(0, Math.min(boardPixels * ratio - size, value)));

  return {
    left: clamp(column * cell + cell * BADGE_X_RATIO - size / 2) / ratio,
    top: clamp(row * cell + cell * BADGE_Y_RATIO - size / 2) / ratio,
    size: size / ratio
  };
}
