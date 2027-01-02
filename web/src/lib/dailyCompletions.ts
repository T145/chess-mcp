/** Local completion marks for Chess.com daily puzzles, used when signed out. */
const DAILY_DONE_KEY = 'chess-mcp:daily-completed';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

function readRaw(): string[] {
  try {
    const raw = window.localStorage.getItem(DAILY_DONE_KEY);
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter(
      (entry): entry is string => typeof entry === 'string' && DATE_PATTERN.test(entry)
    );
  } catch {
    return [];
  }
}

/** The UTC dates this browser has solved, oldest first. */
export function readDailyCompletions(): string[] {
  return [...new Set(readRaw())].toSorted();
}

/** Mark a date solved in this browser and return the updated list. */
export function addDailyCompletion(date: string): string[] {
  if (!DATE_PATTERN.test(date)) return readDailyCompletions();
  const next = [...new Set([...readRaw(), date])].toSorted();
  try {
    window.localStorage.setItem(DAILY_DONE_KEY, JSON.stringify(next));
  } catch {
    // The in-memory calendar marks still work for this tab.
  }
  return next;
}
