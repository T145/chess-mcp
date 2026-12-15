import { describe, expect, it } from 'vitest';

import { badgePosition } from '../../web/src/lib/boardGeometry.js';

const BOARD = 696;

describe('the review badge position', { tags: ['unit'] }, () => {
  it('sizes the badge to a third of a cell, in whole pixels', () => {
    // 696 / 8 = 87 px cells, so the badge is 26 px, not 26.1.
    expect(badgePosition('white', 'e4', BOARD)?.size).toBe(26);
  });

  it('lands on whole board pixels every time', () => {
    for (const square of ['a8', 'b1', 'd5', 'f6', 'f8', 'h1']) {
      const badge = badgePosition('white', square, BOARD);
      expect(Number.isInteger(badge?.left)).toBe(true);
      expect(Number.isInteger(badge?.top)).toBe(true);
    }
  });

  it('sits on the destination square, above and to the right of its centre', () => {
    // f8 is the sixth file, eighth rank: cell (5, 0) counting from the top-left,
    // so the badge is centred at 95% across and 5% down, then clamped to the edge.
    expect(badgePosition('white', 'f8', BOARD)).toEqual({ left: 505, top: 0, size: 26 });
    // A square with room above it keeps the badge inside the cell's corner.
    expect(badgePosition('white', 'f6', BOARD)).toEqual({ left: 505, top: 165, size: 26 });
  });

  it('follows the orientation', () => {
    const white = badgePosition('white', 'a8', BOARD);
    const black = badgePosition('black', 'a8', BOARD);
    expect(white?.left).toBeLessThan(BOARD / 2);
    expect(black?.left).toBeGreaterThan(BOARD / 2);
  });

  it('never leaves the board', () => {
    for (const orientation of ['white', 'black'] as const) {
      for (const square of ['a8', 'h8', 'a1', 'h1', 'e4']) {
        const badge = badgePosition(orientation, square, BOARD);
        expect(badge).not.toBeNull();
        if (!badge) continue;
        expect(badge.left).toBeGreaterThanOrEqual(0);
        expect(badge.top).toBeGreaterThanOrEqual(0);
        expect(badge.left + badge.size).toBeLessThanOrEqual(BOARD);
        expect(badge.top + badge.size).toBeLessThanOrEqual(BOARD);
      }
    }
  });

  it('draws nothing without a square or a measured board', () => {
    expect(badgePosition('white', 'zz9', BOARD)).toBeNull();
    expect(badgePosition('white', 'e4', 0)).toBeNull();
  });
});
