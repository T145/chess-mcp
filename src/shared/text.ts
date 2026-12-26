/** First value that is neither undefined nor empty, else the fallback. */
export function firstNonEmpty(
  fallback: string,
  ...values: readonly (string | undefined)[]
): string {
  for (const value of values) {
    if (value !== undefined && value !== '') return value;
  }
  return fallback;
}

/** Trim a display name to 40 characters, using the fallback when it is empty. */
export function cleanDisplayName(name: string | undefined, fallback: string): string {
  const trimmed = name?.trim().slice(0, 40);
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

/** Uppercase the first character, leaving the rest untouched. */
export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Case-insensitive player-name comparison for imported-game matching. */
export function samePlayerName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}
