/**
 * Seeded sampling from a policy distribution.
 *
 * Maia returns the masked policy as `Map<UCI, probability>`; sampling from it
 * with the seat's own RNG (instead of the engine's) is what makes a bot game
 * reproducible from its stored seed while still avoiding a scripted opening.
 */
export function samplePolicy(
  moves: ReadonlyMap<string, number>,
  random: () => number
): string | null {
  let total = 0;
  for (const probability of moves.values()) {
    if (Number.isFinite(probability) && probability > 0) total += probability;
  }
  if (total <= 0) return null;

  let target = random() * total;
  let last: string | null = null;
  for (const [move, probability] of moves) {
    if (!Number.isFinite(probability) || probability <= 0) continue;
    last = move;
    target -= probability;
    if (target <= 0) return move;
  }
  return last;
}
