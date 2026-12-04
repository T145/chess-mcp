/** Puzzle rating constants and the ELO exchange between a player and a puzzle. */

export const PUZZLE_RATING_START = 1200;
export const PUZZLE_RATING_FLOOR = 100;
/** Provisional K-factor applies while the account has fewer rated attempts. */
export const PUZZLE_RATING_PROVISIONAL_GAMES = 30;
const K_PROVISIONAL = 40;
const K_ESTABLISHED = 20;

/** Expected score for `rating` against `opponent` in (0, 1). */
export function expectedScore(rating: number, opponent: number): number {
  return 1 / (1 + 10 ** ((opponent - rating) / 400));
}

/** K-factor: 40 while provisional, 20 once settled. */
export function kFactor(games: number): number {
  return games < PUZZLE_RATING_PROVISIONAL_GAMES ? K_PROVISIONAL : K_ESTABLISHED;
}

export interface RatingExchangeInput {
  readonly rating: number;
  /** Rated attempts so far; drives the provisional K-factor. */
  readonly games: number;
  /** The puzzle's rating from the index (Lichess rating). */
  readonly opponent: number;
  /**
   * Fraction of the puzzle completed: 1 for a clean solve, `steps /
   * totalSteps` when it is missed. Clamped to [0, 1].
   */
  readonly score: number;
}

export interface RatingExchange {
  readonly before: number;
  readonly after: number;
  /** Signed gain/loss, e.g. +12 or -8. */
  readonly delta: number;
}

/**
 * Apply one ELO exchange; the result never drops below {@link PUZZLE_RATING_FLOOR}.
 * A missed puzzle (score < 1) never gains rating: partial credit only softens
 * the loss, so faring well on a puzzle far above you costs nothing instead of
 * paying out Elo points for a failed attempt.
 */
export function updateRating(input: Readonly<RatingExchangeInput>): RatingExchange {
  const before = Math.max(PUZZLE_RATING_FLOOR, Math.round(input.rating));
  const opponent = Math.max(1, Math.round(input.opponent));
  const score = Math.min(1, Math.max(0, input.score));
  const expected = expectedScore(before, opponent);
  let delta = Math.round(kFactor(input.games) * (score - expected));
  if (score < 1 && delta > 0) delta = 0;
  const after = Math.max(PUZZLE_RATING_FLOOR, before + delta);
  return { before, after, delta: after - before };
}
