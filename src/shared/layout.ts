/**
 * The squares on a board edge. A fitted square is a whole number of cells, so
 * every cell lands on an exact pixel: a board 8 px too wide for its grid leaves
 * the last file a fraction of a pixel narrower, which shows up as hairline seams
 * between the squares and a highlight that looks a hair off its square.
 */
export const BOARD_CELLS = 8;

/**
 * The largest whole number of board cells that fits inside a `width` x `height`
 * box after reserving room for siblings that share it. `reserveWidth` is taken
 * from the side (the eval bar) and `reserveHeight` from above and below (the
 * player cards). Returns 0 when nothing fits, so callers can hold off drawing
 * a zero-sized board.
 */
export function fitSquare(
  width: number,
  height: number,
  reserveWidth = 0,
  reserveHeight = 0
): number {
  const availableWidth = Math.max(0, width - reserveWidth);
  const availableHeight = Math.max(0, height - reserveHeight);
  const cells = Math.floor(Math.min(availableWidth, availableHeight) / BOARD_CELLS);
  return Math.max(0, cells) * BOARD_CELLS;
}
