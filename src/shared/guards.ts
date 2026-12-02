/** Safe identifier shared by games, courses, profiles, and progress rows. */
export const ID_PATTERN = /^[\w-]{1,64}$/u;

/** A non-null, non-array object — what the JSON validators treat as a record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Structurally identical to the `Color` union in the protocol. */
export function isColor(value: unknown): value is 'white' | 'black' {
  return value === 'white' || value === 'black';
}
