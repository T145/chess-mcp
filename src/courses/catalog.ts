import { UserError } from '../errors.js';
import type { OpeningLine } from '../shared/openings.js';

export function normalizeQuery(value: string): string {
  return value.trim().toLowerCase();
}

/** Filter by ECO/name for the picker and the list_openings tool. */
export function searchOpenings(
  catalog: readonly OpeningLine[],
  query: string | undefined,
  limit: number
): OpeningLine[] {
  const needle = query ? normalizeQuery(query) : '';
  return catalog
    .filter(
      (entry) =>
        needle.length === 0 ||
        normalizeQuery(entry.name).includes(needle) ||
        entry.eco.toLowerCase().includes(needle)
    )
    .slice(0, limit);
}

/** Exact ECO, exact name, then unique substring match (case-insensitive). */
export function resolveOpening(catalog: readonly OpeningLine[], query: string): OpeningLine {
  const needle = normalizeQuery(query);
  if (!needle) throw new UserError('opening must not be empty.');

  const exactEco = catalog.filter((entry) => entry.eco.toLowerCase() === needle);
  if (exactEco.length === 1 && exactEco[0]) return exactEco[0];

  const exactName = catalog.filter((entry) => normalizeQuery(entry.name) === needle);
  if (exactName.length === 1 && exactName[0]) return exactName[0];

  const matches = catalog.filter(
    (entry) =>
      normalizeQuery(entry.name).includes(needle) || entry.eco.toLowerCase().startsWith(needle)
  );
  const only = matches.length === 1 ? matches[0] : undefined;
  if (only) return only;

  if (matches.length > 1) {
    const suggestions = matches
      .slice(0, 5)
      .map((entry) => `${entry.eco} ${entry.name}`)
      .join('; ');
    throw new UserError(
      `Opening "${query}" is ambiguous (${matches.length} matches). Try one of: ${suggestions}.`
    );
  }

  throw new UserError(
    `No opening named "${query}". Call list_openings to search the downloaded catalog.`
  );
}
