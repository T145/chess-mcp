import type { PuzzleHistoryEntry, PuzzleHistoryInput } from '../../../src/shared/puzzles';
import { isRecord } from '../../../src/shared/guards';

/** Signed-out attempt history lives in the browser, keyed like the counters. */
const HISTORY_KEY = 'chess-mcp:puzzle-history';
const HISTORY_LIMIT = 50;

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isHistoryEntry(value: unknown): value is PuzzleHistoryEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'number' &&
    typeof value.puzzleId === 'string' &&
    isNullableNumber(value.puzzleRating) &&
    Array.isArray(value.themes) &&
    value.themes.every((tag) => typeof tag === 'string') &&
    typeof value.solved === 'boolean' &&
    typeof value.score === 'number' &&
    typeof value.steps === 'number' &&
    typeof value.hints === 'number' &&
    isNullableNumber(value.ratingDelta) &&
    typeof value.createdAt === 'number'
  );
}

/** The browser's attempt history; unreadable storage reads as empty. */
export function readPuzzleHistory(): PuzzleHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry) => isHistoryEntry(entry))
      .map((entry) => ({
        id: entry.id,
        puzzleId: entry.puzzleId,
        puzzleRating: entry.puzzleRating,
        themes: [...entry.themes],
        solved: entry.solved,
        score: entry.score,
        steps: entry.steps,
        hints: entry.hints,
        ratingDelta: entry.ratingDelta,
        createdAt: entry.createdAt
      }));
  } catch {
    return [];
  }
}

export function writePuzzleHistory(entries: readonly PuzzleHistoryEntry[]): void {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, HISTORY_LIMIT)));
  } catch {
    // The in-memory panel still shows the attempt for this tab.
  }
}

/** Add one attempt to the front of the browser's history and persist it. */
export function prependPuzzleHistory(
  entries: readonly PuzzleHistoryEntry[],
  input: Readonly<PuzzleHistoryInput>,
  createdAt: number
): PuzzleHistoryEntry[] {
  const id = entries.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
  const next: PuzzleHistoryEntry[] = [
    { id, ...input, themes: [...input.themes], createdAt },
    ...entries
  ].slice(0, HISTORY_LIMIT);
  writePuzzleHistory(next);
  return next;
}

/** A compact local timestamp for one attempt row. */
export function formatAttemptTime(ms: number): string {
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}
