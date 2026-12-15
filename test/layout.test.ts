import { describe, expect, it } from 'vitest';

import { BOARD_CELLS, fitSquare } from '../src/shared/layout.js';

describe('fitSquare', { tags: ['unit'] }, () => {
  it('fits the width when the box is wider than it is tall', () => {
    expect(fitSquare(800, 600)).toBe(600);
  });

  it('fits the height when the box is taller than it is wide', () => {
    // A 2K/4K game column: the board is capped by width, not by the tall viewport.
    expect(fitSquare(1200, 1800)).toBe(1200);
  });

  it('subtracts the eval bar from the width and the player cards from the height', () => {
    // 1200 - 28 = 1172, rounded down to the last whole cell.
    expect(fitSquare(1200, 1800, 28, 104)).toBe(1168);
    expect(fitSquare(1200, 1000, 28, 104)).toBe(896);
  });

  it('floors fractional measurements so the board never overflows', () => {
    expect(fitSquare(640.9, 900.7)).toBe(640);
    expect(fitSquare(640.9, 900.7, 0.4, 0.4)).toBe(640);
  });

  it('keeps every cell on a whole pixel', () => {
    expect(fitSquare(1200, 1800, 28, 104) % BOARD_CELLS).toBe(0);
    expect(fitSquare(1000, 1000) / BOARD_CELLS).toBe(125);
    // 999 px fits 124 cells; the last 7 px are left to the layout.
    expect(fitSquare(999, 999)).toBe(992);
  });

  it('returns 0 when the reserves use up the box', () => {
    expect(fitSquare(100, 100, 100, 0)).toBe(0);
    expect(fitSquare(100, 100, 0, 120)).toBe(0);
    expect(fitSquare(0, 0)).toBe(0);
    expect(fitSquare(7, 7)).toBe(0);
  });
});
