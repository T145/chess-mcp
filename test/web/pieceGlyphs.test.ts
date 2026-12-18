import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function repoPath(relative: string): string {
  return fileURLToPath(new URL(`../../${relative}`, import.meta.url));
}

const PIECES = ['king', 'queen', 'rook', 'bishop', 'knight'] as const;

describe('move-list piece glyphs', { tags: ['unit'] }, () => {
  it('ships the Chess V3 icon font the move classes draw from', () => {
    const font = readFileSync(repoPath('web/public/fonts/chessglyph-v3.woff2'));

    expect(font.subarray(0, 4).toString('latin1')).toBe('wOF2');
    expect(font.length).toBeGreaterThan(1024);
  });

  it('defines a glyph for every piece and colour a reading can draw', () => {
    const css = readFileSync(repoPath('web/src/styles.css'), 'utf8');

    expect(css).toContain("font-family: 'Chess V3'");
    expect(css).toContain("url('/fonts/chessglyph-v3.woff2')");
    for (const piece of PIECES) {
      for (const side of ['white', 'black']) {
        expect(css).toMatch(
          new RegExp(`\\.move-piece\\.${piece}-${side}::before\\s*\\{\\s*content: '[^']+';`, 'u')
        );
      }
    }
  });
});
