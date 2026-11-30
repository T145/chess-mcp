import { randomInt } from 'node:crypto';

/** Non-negative 31-bit seed for a bot seat. */
export function newBotSeed(): number {
  return randomInt(0, 2 ** 31);
}

/**
 * Deterministic PRNG (mulberry32) for seeded choices such as book moves and
 * think-time jitter. The same seed and the same call sequence always produce the
 * same numbers, which is what makes a bot game reproducible without scripting it.
 */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
