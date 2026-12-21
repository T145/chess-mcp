/**
 * Multiple-choice questions are graded by option id, so their display order is
 * free. Authors — mostly LLMs — write the correct option first, so showing the
 * authored order gives the answer away; an unsolved question shuffles its
 * options on every viewing instead.
 *
 * `random` is a `Math.random` replacement returning a number below 1, injected
 * so the draw is testable.
 */
export function shuffledOptions<T>(options: readonly T[], random: () => number = Math.random): T[] {
  const pool = [...options];
  const shuffled: T[] = [];
  while (pool.length > 0) {
    const index = Math.floor(random() * pool.length);
    // random() is below 1, so `index` is a real slot in the pool.
    shuffled.push(...pool.splice(index, 1));
  }
  // A draw that happens to match the authored order still puts the answer
  // where the author wrote it: rotate it so every viewing visibly shuffles.
  if (shuffled.length > 1 && shuffled.every((item, index) => item === options[index])) {
    return [...shuffled.slice(1), ...shuffled.slice(0, 1)];
  }
  return shuffled;
}
