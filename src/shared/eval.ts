/** Centipawn value used for "mate" evaluations in review maths and graphs. */
export const MATE_CP = 10_000;

/**
 * Width of the mate window below MATE_CP. Mate scores encode the distance in
 * moves as `MATE_CP - moves`, so a score at or beyond this edge is a forced
 * mate and closer mates score higher.
 */
export const MATE_WINDOW = 100;

/**
 * White-POV score for a forced mate in `moves` moves. The distance is clamped
 * to the mate window so every encoded mate stays recognisable as one.
 */
export function mateScore(moves: number, whiteMates: boolean): number {
  const distance = Math.max(1, Math.min(MATE_WINDOW, Math.trunc(moves)));
  const value = MATE_CP - distance;
  return whiteMates ? value : -value;
}

/**
 * Moves until mate for a white-POV score, or null when it is not a mate score.
 * A bare ±MATE_CP (a checkmate already on the board, or a review saved before
 * distances were encoded) reports 0, meaning the distance is not known.
 */
export function mateDistance(cp: number): number | null {
  if (Math.abs(cp) < MATE_CP - MATE_WINDOW) return null;
  return Math.max(0, MATE_CP - Math.abs(cp));
}

/** True when a mover-POV score is a forced mate for the side being scored. */
export function isWinningMate(cp: number): boolean {
  return cp >= MATE_CP - MATE_WINDOW;
}

/** Lichess-style logistic curve: cp (mover POV) to win probability, 0-100. */
export function winProbability(cp: number): number {
  const clamped = Math.max(-2_000, Math.min(2_000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/** Per-move accuracy from the drop in win probability (Lichess-derived). */
export function accuracyFromWinDrop(winDrop: number): number {
  const drop = Math.max(0, winDrop);
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
}

/** Human-readable evaluation, e.g. "+1.20", "-0.35", "+M3", "-M3", or "+M". */
export function formatEval(cp: number): string {
  const distance = mateDistance(cp);
  if (distance !== null) {
    const suffix = distance === 0 ? '' : String(distance);
    return cp > 0 ? `+M${suffix}` : `-M${suffix}`;
  }
  const pawns = cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
}
