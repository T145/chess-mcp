import { describe, expect, it } from 'vitest';

import { buildOpeningCatalog } from '../src/openings/build.js';
import {
  CATALOG_HEADER,
  formatSanLine,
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

describe('opening catalog', () => {
  it('derives one line per named opening with canonical SAN', () => {
    const catalog = buildOpeningCatalog([SOURCE]);
    expect(catalog).toHaveLength(2);

    const najdorf = catalog.find((entry) => entry.eco === 'B90');
    expect(najdorf).toBeDefined();
    expect(najdorf?.moves).toEqual(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']);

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
});
