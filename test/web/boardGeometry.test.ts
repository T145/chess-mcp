import { describe, expect, it } from 'vitest';

import {
  arrowGeometry,
  badgePosition,
  type ArrowShapeStyle
} from '../../web/src/lib/boardGeometry.js';

const BOARD = 696;

/** The proportions of the solid best-move arrow. */
const STYLE: ArrowShapeStyle = {
  startOffset: 0.3,
  tipInset: 0.1,
  headLength: 0.36,
  headHalfWidth: 0.26
};

function firstPoint(points: string): { x: number; y: number } {
  const [x, y] = (points.split(' ')[0] ?? '').split(',');
  return { x: Number(x), y: Number(y) };
}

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

  it('lands on whole device pixels on a scaled display', () => {
    // 125% scaling: the board is 697.6 CSS px, which is 872 device pixels - 109
    // per cell - so the badge is 33 device pixels on a whole-pixel offset.
    const board = 697.6;
    const badge = badgePosition('white', 'f8', board, 1.25);
    expect(badge).not.toBeNull();
    if (!badge) return;
    for (const value of [badge.left, badge.top, badge.size]) {
      expect(Number.isInteger(Math.round(value * 1.25))).toBe(true);
      expect(Math.abs(value * 1.25 - Math.round(value * 1.25))).toBeLessThan(1e-6);
    }
    expect(Math.round(badge.size * 1.25)).toBe(33);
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

describe('review arrow geometry', { tags: ['unit'] }, () => {
  it('draws a straight stem and a head that stops short of the target centre', () => {
    const shape = arrowGeometry('white', 'e2', 'e4', STYLE);
    expect(shape).not.toBeNull();
    if (!shape) return;

    // e2 to e4 is a straight file, so the stem has a single leg.
    expect(shape.stem.match(/L/gu)).toHaveLength(1);
    const tip = firstPoint(shape.head);
    // The tip lands inside e4's square, just above its centre (e4 is at y=1152).
    expect(tip.x).toBeCloseTo(1152, 0);
    expect(tip.y).toBeGreaterThan(1152);
    expect(tip.y).toBeLessThan(1152 + 2048 / 8);
    expect(shape.head.split(' ')).toHaveLength(3);
    // The head's decoration circle sits between the base and the tip.
    expect(shape.headCenter.y).toBeGreaterThan(tip.y);
    expect(shape.headCenter.y).toBeLessThan(tip.y + 2048 / 8);
    expect(shape.headSize).toBeGreaterThan(30);
    expect(shape.headSize).toBeLessThan(2048 / 8);
  });

  it('turns a knight arrow at a right angle so it traces the L', () => {
    const shape = arrowGeometry('white', 'g1', 'f3', STYLE);
    expect(shape).not.toBeNull();
    if (!shape) return;

    // g1 (1664, 1920) to f3 (1408, 1408): the two-square rank leg comes first,
    // so the elbow is directly above g1 at f3's rank.
    expect(shape.stem.match(/L/gu)).toHaveLength(2);
    expect(shape.stem).toContain('1664.00,1408.00');
  });

  it('follows the board orientation', () => {
    const white = arrowGeometry('white', 'e2', 'e4', STYLE);
    const black = arrowGeometry('black', 'e2', 'e4', STYLE);
    expect(white).not.toBeNull();
    expect(black).not.toBeNull();
    if (!white || !black) return;
    expect(firstPoint(white.head).y).toBeLessThan(1920);
    expect(firstPoint(black.head).y).toBeGreaterThan(128);
  });

  it('draws nothing without two distinct real squares', () => {
    expect(arrowGeometry('white', 'e2', 'e2', STYLE)).toBeNull();
    expect(arrowGeometry('white', 'e2', 'zz9', STYLE)).toBeNull();
  });
});
