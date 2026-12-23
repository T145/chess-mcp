import { describe, expect, it } from 'vitest';

import {
  COPY_TONE_DISTANCE,
  DUPLICATE_SIMILARITY,
  FINGERPRINT_BANDS,
  FINGERPRINT_GRID,
  classifyThemeArt,
  fingerprintMask,
  fingerprintSimilarity,
  fingerprintTheme,
  inkToneDistance,
  normaliseMask,
  type InkTone,
  type PieceMask
} from '../src/shared/themeFingerprint.js';

/** Builds a mask from rows of text: `#` is ink, anything else is background. */
function maskFrom(rows: readonly string[]): PieceMask {
  const width = rows[0]?.length ?? 0;
  const data = new Uint8Array(width * rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x += 1) {
      if (row[x] === '#') data[y * width + x] = 1;
    }
  });
  return { width, height: rows.length, data };
}

const BLOCK = maskFrom(['####', '####', '####', '####']);
const NOTCHED = maskFrom(['###.', '####', '####', '####']);
const LEANING_LEFT = maskFrom(['##..', '##..', '###.', '####']);
const LEANING_RIGHT = maskFrom(['..##', '..##', '.###', '####']);

describe('normaliseMask', { tags: ['unit'] }, () => {
  it('spans the ink and ignores surrounding padding', () => {
    const padded = maskFrom(['........', '..####..', '..####..', '........']);

    expect(Array.from(normaliseMask(padded, 4))).toEqual(Array.from(normaliseMask(BLOCK, 4)));
  });

  it('resamples the same shape at any size to the same grid', () => {
    const doubled = maskFrom(Array.from({ length: 8 }, () => '########'));

    expect(Array.from(normaliseMask(doubled))).toEqual(Array.from(normaliseMask(BLOCK)));
  });

  it('leaves an empty mask empty', () => {
    const empty = maskFrom(['....', '....']);

    expect(Array.from(normaliseMask(empty, 4))).toEqual(Array.from(new Uint8Array(16)));
  });
});

describe('fingerprintMask', { tags: ['unit'] }, () => {
  it('encodes one hex digit per band measurement', () => {
    const fingerprint = fingerprintMask(BLOCK);

    expect(fingerprint.code).toHaveLength(FINGERPRINT_BANDS * 3);
    expect(fingerprint.vector).toHaveLength(FINGERPRINT_BANDS * 3);
    expect(fingerprint.code).toMatch(/^[0-9a-f]+$/u);
    // A full block starts and ends at the silhouette's own edges in every band.
    expect(fingerprint.vector.slice(0, 3)).toEqual([0, 15, 15]);
  });

  it('separates shapes that only differ by a notch', () => {
    expect(fingerprintMask(NOTCHED).code).not.toBe(fingerprintMask(BLOCK).code);
  });

  it('separates mirrored silhouettes', () => {
    const left = fingerprintMask(LEANING_LEFT);
    const right = fingerprintMask(LEANING_RIGHT);

    expect(left.code).not.toBe(right.code);
    // Each band starts at the left edge for one and at the right edge for the other.
    expect(left.vector[0]).toBeLessThan(right.vector[0] ?? 0);
  });

  it('is stable across sizes of the same artwork', () => {
    const small = fingerprintMask(BLOCK);
    const large = fingerprintMask(maskFrom(Array.from({ length: 32 }, () => '#'.repeat(32))));

    expect(large.code).toBe(small.code);
  });
});

describe('fingerprintTheme', { tags: ['unit'] }, () => {
  it('produces a grouped hex uniqueness code', () => {
    const theme = fingerprintTheme({ wQ: BLOCK, bQ: NOTCHED });

    expect(theme.code).toMatch(/^[0-9a-f]{4}(-[0-9a-f]{4}){3}$/u);
    expect(Object.keys(theme.pieces)).toEqual(['bQ', 'wQ']);
  });

  it('keeps the code identical when the pieces are listed in another order', () => {
    expect(fingerprintTheme({ wQ: BLOCK, bQ: NOTCHED }).code).toBe(
      fingerprintTheme({ bQ: NOTCHED, wQ: BLOCK }).code
    );
  });

  it('changes the code when any piece changes', () => {
    const base = fingerprintTheme({ wQ: BLOCK, bQ: NOTCHED });
    const swapped = fingerprintTheme({ wQ: BLOCK, bQ: BLOCK });

    expect(swapped.code).not.toBe(base.code);
  });
});

describe('fingerprintSimilarity', { tags: ['unit'] }, () => {
  it('scores identical themes 1, however the pieces are ordered', () => {
    const theme = fingerprintTheme({ wQ: BLOCK, bQ: NOTCHED });

    expect(fingerprintSimilarity(theme, theme)).toBe(1);
    expect(fingerprintSimilarity(theme, fingerprintTheme({ bQ: NOTCHED, wQ: BLOCK }))).toBe(1);
  });

  it('ranks look-alikes above strangers', () => {
    const theme = fingerprintTheme({ wQ: BLOCK, bQ: LEANING_LEFT });
    const close = fingerprintTheme({ wQ: NOTCHED, bQ: LEANING_LEFT });
    const far = fingerprintTheme({ wQ: LEANING_RIGHT, bQ: LEANING_RIGHT });

    const near = fingerprintSimilarity(theme, close);
    const distant = fingerprintSimilarity(theme, far);

    expect(near).toBeLessThan(1);
    expect(near).toBeGreaterThan(distant);
  });

  it('scores themes with no piece in common 0', () => {
    expect(
      fingerprintSimilarity(fingerprintTheme({ wQ: BLOCK }), fingerprintTheme({ bK: BLOCK }))
    ).toBe(0);
  });
});

describe('inkToneDistance', { tags: ['unit'] }, () => {
  it('reports the channel that differs most', () => {
    const grey: InkTone = { red: 90, green: 90, blue: 90 };
    const blue: InkTone = { red: 70, green: 100, blue: 140 };

    expect(inkToneDistance(grey, grey)).toBe(0);
    expect(inkToneDistance(grey, blue)).toBe(50);
    expect(COPY_TONE_DISTANCE).toBeGreaterThan(0);
  });
});

describe('classifyThemeArt', { tags: ['unit'] }, () => {
  const shape = fingerprintTheme({ wN: LEANING_LEFT });
  const other = fingerprintTheme({ wN: LEANING_RIGHT });
  const grey: InkTone = { red: 100, green: 100, blue: 100 };
  const nearGrey: InkTone = { red: 110, green: 105, blue: 100 };
  const blue: InkTone = { red: 50, green: 90, blue: 180 };

  const lichess = { id: 'lichess-staunty', fingerprint: shape, tone: grey };
  const copy = { id: 'sharechess-staunty', fingerprint: shape, tone: nearGrey };
  const recolour = { id: 'sharechess-staunty_blue', fingerprint: shape, tone: blue };
  const distinct = { id: 'sharechess-maya', fingerprint: other, tone: grey };

  it('tells a copy from a recolour by its ink tone', () => {
    const groups = classifyThemeArt([lichess, copy, recolour, distinct]);

    expect(groups).toEqual([
      {
        keep: 'lichess-staunty',
        copies: ['sharechess-staunty'],
        recolours: ['sharechess-staunty_blue']
      }
    ]);
  });

  it('folds every repeat into the family it matched, and leaves a stranger alone', () => {
    const blue2 = { id: 'sharechess-staunty_mint', fingerprint: shape, tone: blue };
    const groups = classifyThemeArt([lichess, recolour, blue2]);

    expect(groups).toEqual([
      {
        keep: 'lichess-staunty',
        copies: [],
        recolours: ['sharechess-staunty_blue', 'sharechess-staunty_mint']
      }
    ]);
    expect(classifyThemeArt([lichess, distinct])).toEqual([]);
  });

  it('gives the group to whichever theme comes first', () => {
    expect(classifyThemeArt([copy, lichess])).toEqual([
      { keep: 'sharechess-staunty', copies: ['lichess-staunty'], recolours: [] }
    ]);
  });

  it('honours both thresholds', () => {
    expect(classifyThemeArt([lichess, distinct], { similarity: 0 })).toEqual([
      { keep: 'lichess-staunty', copies: ['sharechess-maya'], recolours: [] }
    ]);
    expect(classifyThemeArt([lichess, copy], { toneDistance: 0 })).toEqual([
      { keep: 'lichess-staunty', copies: [], recolours: ['sharechess-staunty'] }
    ]);
    expect(DUPLICATE_SIMILARITY).toBeGreaterThan(0.9);
  });

  it('measures on the shared fingerprint grid', () => {
    expect(FINGERPRINT_GRID).toBe(16);
    expect(normaliseMask(BLOCK)).toHaveLength(FINGERPRINT_GRID * FINGERPRINT_GRID);
  });
});
