/**
 * The squares on a board edge. A fitted square is a whole number of cells, so
 * every cell lands on an exact pixel: a board 8 px too wide for its grid leaves
 * the last file a fraction of a pixel narrower, which shows up as hairline seams
 * between the squares and a highlight that looks a hair off its square.
 */
export const BOARD_CELLS = 8;

/**
 * The largest board that fits inside a `width` x `height` box after reserving
 * room for siblings that share it, sized so every cell is a whole number of
 * *device* pixels. `reserveWidth` is taken from the side (the eval bar) and
 * `reserveHeight` from above and below (the player cards).
 *
 * `devicePixelRatio` is the screen's, and it matters: at 125% scaling a 696 px
 * board is 870 device pixels, which is not divisible by 8, so each square edge
 * falls between physical pixels and antialiases into a soft, uneven seam. Fitting
 * in device pixels instead keeps cells exact on any display. The returned size is
 * in CSS pixels and may be fractional for that reason. Returns 0 when nothing
 * fits, so callers can hold off drawing a zero-sized board.
 */
export function fitSquare(
  width: number,
  height: number,
  reserveWidth = 0,
  reserveHeight = 0,
  devicePixelRatio = 1
): number {
  const availableWidth = Math.max(0, width - reserveWidth);
  const availableHeight = Math.max(0, height - reserveHeight);
  const available = Math.min(availableWidth, availableHeight);
  const ratio = devicePixelRatio > 0 ? devicePixelRatio : 1;
  const cells = Math.max(0, Math.floor((available / BOARD_CELLS) * ratio));
  return (cells * BOARD_CELLS) / ratio;
}
