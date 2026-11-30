/** Small numeric parsers shared by the bot commands. */

export function numberOption(value: string | undefined, fallback: number, label: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${label} must be a positive number.`);
  }
  return Math.floor(parsed);
}

/** Same as {@link numberOption} but accepts 0 and nullable input. */
export function optionalCount(value: string | undefined, label: string): number | null {
  if (value === undefined || value.trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${label} must be zero or a positive number.`);
  }
  return Math.floor(parsed);
}
