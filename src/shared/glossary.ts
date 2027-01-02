import { RULE_ENTRIES } from './glossary/rules.js';
import { PIECE_ENTRIES } from './glossary/pieces.js';
import { TACTIC_ENTRIES } from './glossary/tactics.js';
import { STRATEGY_ENTRIES } from './glossary/strategy.js';
import { OPENING_ENTRIES } from './glossary/openings.js';
import { ENDGAME_ENTRIES } from './glossary/endgames.js';
import { NOTATION_ENTRIES } from './glossary/notation.js';
import { ANALYSIS_ENTRIES } from './glossary/analysis.js';
import { TIME_ENTRIES } from './glossary/timeControls.js';

/**
 * Chess terms for the Learn page and any lookup that wants a plain-language
 * definition. Definitions stay short (one to three sentences) and use the
 * vocabulary of the rest of the app.
 */
export const GLOSSARY_CATEGORIES = [
  'Rules',
  'Pieces & Moves',
  'Tactics',
  'Strategy',
  'Openings',
  'Endgames',
  'Notation',
  'Analysis & Ratings',
  'Time Controls'
] as const;

export type GlossaryCategory = (typeof GLOSSARY_CATEGORIES)[number];

export function isGlossaryCategory(value: string): value is GlossaryCategory {
  return (GLOSSARY_CATEGORIES as readonly string[]).includes(value);
}

export interface GlossaryEntry {
  /** Stable slug, also used as the anchor on the Learn page. */
  readonly id: string;
  readonly term: string;
  readonly category: GlossaryCategory;
  readonly definition: string;
  /** Other names players search for, e.g. "castle" for castling. */
  readonly aliases?: readonly string[];
  /** Slugs of related entries. */
  readonly seeAlso?: readonly string[];
}

const ENTRIES: readonly GlossaryEntry[] = [
  ...RULE_ENTRIES,
  ...PIECE_ENTRIES,
  ...TACTIC_ENTRIES,
  ...STRATEGY_ENTRIES,
  ...OPENING_ENTRIES,
  ...ENDGAME_ENTRIES,
  ...NOTATION_ENTRIES,
  ...ANALYSIS_ENTRIES,
  ...TIME_ENTRIES
];

function byTerm(left: Readonly<GlossaryEntry>, right: Readonly<GlossaryEntry>): number {
  const order = left.term.localeCompare(right.term, 'en', { sensitivity: 'base' });
  return order === 0 ? left.id.localeCompare(right.id) : order;
}

/** Every entry, sorted alphabetically by term. */
export const GLOSSARY_ENTRIES: readonly GlossaryEntry[] = [...ENTRIES].toSorted(byTerm);

export function findGlossaryEntry(id: string): GlossaryEntry | null {
  return GLOSSARY_ENTRIES.find((entry) => entry.id === id) ?? null;
}

function haystack(entry: Readonly<GlossaryEntry>): string {
  return [entry.term, entry.definition, ...(entry.aliases ?? [])].join(' ').toLowerCase();
}

/**
 * Search terms, definitions, and aliases. Every whitespace-separated word of
 * the query must appear somewhere in the entry. An empty query returns every
 * entry (still filtered by category), in alphabetical order.
 */
export function searchGlossary(
  query: string,
  category?: GlossaryCategory | null
): readonly GlossaryEntry[] {
  const filtered = category
    ? GLOSSARY_ENTRIES.filter((entry) => entry.category === category)
    : GLOSSARY_ENTRIES;
  const words = query
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word.length > 0);
  if (words.length === 0) return [...filtered];
  return filtered.filter((entry) => {
    const text = haystack(entry);
    return words.every((word) => text.includes(word));
  });
}
