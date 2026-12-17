import { describe, expect, it } from 'vitest';

import { buildOpeningCatalog } from '../src/openings/build.js';
import {
  CATALOG_HEADER,
  formatSanLine,
  isMainOpening,
  openingSide,
  parseOpeningCatalog,
  serializeOpeningCatalog
} from '../src/shared/openings.js';

const SOURCE = {
  name: 'test.tsv',
  text: [
    'eco\tname\tpgn',
    'B90\tSicilian Defense: Najdorf Variation\t1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6',
    'C60\tRuy Lopez\t1. e4 e5 2. Nf3 Nc6 3. Bb5',
    // A duplicate name wins once; later lines must not replace the first.
    'C60\tRuy Lopez\t1. e4 e5 2. Nf3 Nc6 3. Bc4'
  ].join('\n')
};

describe('opening catalog', { tags: ['unit'] }, () => {
  it('derives one line per named opening with canonical SAN', () => {
    const catalog = buildOpeningCatalog([SOURCE]);
    expect(catalog).toHaveLength(2);

    const najdorf = catalog.find((entry) => entry.eco === 'B90');
    expect(najdorf).toBeDefined();
    expect(najdorf?.moves).toEqual([
      'e4',
      'c5',
      'Nf3',
      'd6',
      'd4',
      'cxd4',
      'Nxd4',
      'Nf6',
      'Nc3',
      'a6'
    ]);

    // The first Ruy Lopez line wins over the later duplicate name.
    const ruy = catalog.find((entry) => entry.eco === 'C60');
    expect(ruy?.moves.at(-1)).toBe('Bb5');
  });

  it('round-trips through the catalog text format', () => {
    const catalog = buildOpeningCatalog([SOURCE]);
    const text = serializeOpeningCatalog(catalog);
    expect(text.startsWith(`${CATALOG_HEADER}\n`)).toBe(true);
    expect(parseOpeningCatalog(text)).toEqual(catalog);
  });

  it('formats numbered movetext for either side to move first', () => {
    expect(formatSanLine(['e4', 'e5', 'Nf3'])).toBe('1. e4 e5 2. Nf3');
    expect(formatSanLine(['c5'], 'black')).toBe('1... c5');
  });

  it('separates family-level names from named variations', () => {
    expect(isMainOpening("Queen's Gambit")).toBe(true);
    expect(isMainOpening('Caro-Kann Defense')).toBe(true);
    expect(isMainOpening('Sicilian Defense: Najdorf Variation')).toBe(false);
    expect(isMainOpening("Queen's Indian Defense, with e3")).toBe(false);
    expect(isMainOpening({ name: 'Ruy Lopez' })).toBe(true);
  });

  it('infers the perspective an opening is normally learned from', () => {
    const catalog = buildOpeningCatalog([SOURCE]);
    const najdorf = catalog.find((entry) => entry.eco === 'B90');
    const ruy = catalog.find((entry) => entry.eco === 'C60');

    expect(najdorf && openingSide(najdorf.name, najdorf.moves)).toBe('black');
    expect(ruy && openingSide(ruy.name, ruy.moves)).toBe('white');

    // Black defenses and gambits are Black's, even when the line's last move
    // is White's...
    expect(openingSide('Caro-Kann Defense', ['e4', 'c6'])).toBe('black');
    expect(openingSide('Sicilian Defense: Najdorf Variation', ['e4', 'c5', 'Nf3'])).toBe('black');
    expect(openingSide('Benko Gambit Accepted', ['d4', 'Nf6', 'c4', 'c5', 'd5', 'b5'])).toBe(
      'black'
    );

    // ...and White's openings stay White's when a variation is named after
    // Black's reply.
    expect(openingSide('Ruy Lopez: Morphy Defense', ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'])).toBe(
      'white'
    );
    expect(
      openingSide('Italian Game: Giuoco Piano', ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'])
    ).toBe('white');
    expect(openingSide("King's Indian Attack: Sicilian Variation", ['Nf3', 'd5', 'g3'])).toBe(
      'white'
    );

    // Black's gambits that hide inside a White family keep their side: the
    // Rousseau Gambit is an "Italian Game" line, but Black offers the f-pawn.
    expect(
      openingSide('Italian Game: Rousseau Gambit', ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'f5'])
    ).toBe('black');
    expect(openingSide("Bishop's Opening: Khan Gambit", ['e4', 'e5', 'Bc4', 'd5'])).toBe('black');
    expect(
      openingSide("Bishop's Opening: Lewis Countergambit, Walker Variation", [
        'e4',
        'e5',
        'Bc4',
        'Bc5',
        'c3',
        'd5',
        'Bxd5',
        'Nf6',
        'd4'
      ])
    ).toBe('black');
    expect(
      openingSide('Italian Game: Blackburne-Kostić Gambit', [
        'e4',
        'e5',
        'Nf3',
        'Nc6',
        'Bc4',
        'Nd4'
      ])
    ).toBe('black');

    // White's gambits inside those same families stay White's.
    expect(
      openingSide("Bishop's Opening: McDonnell Gambit", ['e4', 'e5', 'Bc4', 'Bc5', 'b4'])
    ).toBe('white');
    expect(
      openingSide('Italian Game: Evans Gambit', ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4'])
    ).toBe('white');

    // Unnamed lines fall back to the side that made the last move.
    expect(openingSide('Mystery Line', ['e4'])).toBe('white');
    expect(openingSide('Mystery Line', ['e4', 'c5'])).toBe('black');
    expect(openingSide('Mystery Line', [])).toBe('white');
  });
});
