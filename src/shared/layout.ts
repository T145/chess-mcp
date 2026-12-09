/**
 * The largest square, in whole pixels, that fits inside a `width` x `height`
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
  return Math.floor(Math.min(availableWidth, availableHeight));
}
