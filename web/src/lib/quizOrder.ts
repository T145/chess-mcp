const ORDER_PREFIX = 'chess-mcp:quiz-order:';

function orderKey(courseId: string, quizId: string): string {
  return `${ORDER_PREFIX}${courseId}:${quizId}`;
}

/**
 * Multiple-choice questions are graded by option id, so their display order is
 * free. Authors — mostly LLMs — write the correct option first, so showing the
 * authored order gives the answer away; an unattempted question shuffles its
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

/**
 * The options in a remembered order, or null when the stored ids no longer
 * match the question (it was edited, or the entry belongs to another option set).
 */
export function orderedOptions<T extends { readonly id: string }>(
  options: readonly T[],
  ids: readonly string[]
): T[] | null {
  if (ids.length !== options.length) return null;
  const byId = new Map(options.map((option) => [option.id, option]));
  const ordered: T[] = [];
  for (const id of ids) {
    const option = byId.get(id);
    if (option === undefined || ordered.includes(option)) return null;
    ordered.push(option);
  }
  return ordered;
}

/**
 * The option order frozen by a wrong answer, or null when there is none. A
 * wrong answer keeps the options where they were on every later viewing, so a
 * retry does not move the one the learner just eliminated.
 */
export function savedOrder(courseId: string, quizId: string): string[] | null {
  try {
    const raw = window.localStorage.getItem(orderKey(courseId, quizId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const ids: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'string') return null;
      ids.push(entry);
    }
    return ids;
  } catch {
    return null;
  }
}

export function saveOrder(courseId: string, quizId: string, order: readonly string[]): void {
  try {
    window.localStorage.setItem(orderKey(courseId, quizId), JSON.stringify(order));
  } catch {
    // Without storage the order only holds for the current viewing.
  }
}

export function clearSavedOrder(courseId: string, quizId: string): void {
  try {
    window.localStorage.removeItem(orderKey(courseId, quizId));
  } catch {
    // Nothing to clean up when storage is unavailable.
  }
}
