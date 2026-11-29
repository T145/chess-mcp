/** First value that is neither undefined nor empty, else the fallback. */
export function firstNonEmpty(fallback: string, ...values: readonly (string | undefined)[]): string {
  for (const value of values) {
    if (value !== undefined && value !== '') return value;
  }
  return fallback;
}
