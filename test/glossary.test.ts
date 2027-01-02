import { describe, expect, it } from 'vitest';

import {
  GLOSSARY_CATEGORIES,
  GLOSSARY_ENTRIES,
  findGlossaryEntry,
  isGlossaryCategory,
  searchGlossary
} from '../src/shared/glossary.js';

describe('chess glossary', { tags: ['unit'] }, () => {
  it('has at least 80 entries with unique ids and terms', () => {
    expect(GLOSSARY_ENTRIES.length).toBeGreaterThanOrEqual(80);
    expect(new Set(GLOSSARY_ENTRIES.map((entry) => entry.id)).size).toBe(GLOSSARY_ENTRIES.length);
    expect(new Set(GLOSSARY_ENTRIES.map((entry) => entry.term.toLowerCase())).size).toBe(
      GLOSSARY_ENTRIES.length
    );
  });

  it('keeps every entry complete and in a known category', () => {
    for (const entry of GLOSSARY_ENTRIES) {
      expect(entry.id).toMatch(/^[a-z0-9-]+$/u);
      expect(entry.term.trim().length).toBeGreaterThan(0);
      expect(entry.definition.trim().length).toBeGreaterThan(20);
      expect(isGlossaryCategory(entry.category)).toBe(true);
      expect(GLOSSARY_CATEGORIES).toContain(entry.category);
    }
  });

  it('only links to terms that exist', () => {
    for (const entry of GLOSSARY_ENTRIES) {
      for (const id of entry.seeAlso ?? []) {
        expect(findGlossaryEntry(id), `${entry.id} links to ${id}`).not.toBeNull();
      }
    }
  });

  it('covers every category and sorts entries alphabetically', () => {
    for (const category of GLOSSARY_CATEGORIES) {
      expect(GLOSSARY_ENTRIES.some((entry) => entry.category === category)).toBe(true);
    }
    const terms = GLOSSARY_ENTRIES.map((entry) => entry.term);
    expect(terms).toEqual(
      [...terms].toSorted((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
    );
  });
});

describe('glossary search', { tags: ['unit'] }, () => {
  it('returns every entry in alphabetical order for an empty query', () => {
    expect(searchGlossary('')).toEqual(GLOSSARY_ENTRIES);
    expect(searchGlossary('   ')).toEqual(GLOSSARY_ENTRIES);
  });

  it('finds entries by term, alias, and definition', () => {
    expect(searchGlossary('zugzwang').map((entry) => entry.id)).toContain('zugzwang');
    expect(searchGlossary('castle').map((entry) => entry.id)).toContain('castling');
    expect(searchGlossary('two squares toward the rook').map((entry) => entry.id)).toContain(
      'castling'
    );
  });

  it('requires every word and ignores case', () => {
    const hits = searchGlossary('EN PASSANT');
    expect(hits.map((entry) => entry.id)).toContain('en-passant');
    expect(searchGlossary('knight fork').map((entry) => entry.id)).toContain('fork');
  });

  it('filters by category', () => {
    const tactics = searchGlossary('', 'Tactics');
    expect(tactics.length).toBeGreaterThan(0);
    expect(tactics.every((entry) => entry.category === 'Tactics')).toBe(true);
    expect(tactics.map((entry) => entry.id)).toContain('fork');
    expect(tactics.map((entry) => entry.id)).not.toContain('castling');
  });

  it('returns an empty list when nothing matches', () => {
    expect(searchGlossary('xyzzy')).toEqual([]);
  });
});
