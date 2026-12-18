import { describe, expect, it } from 'vitest';

import { accuracyFromWinDrop, formatEval, MATE_CP } from '../src/shared/eval.js';

describe('formatting an engine score', { tags: ['unit'] }, () => {
  it('prints pawns with a sign, and marks the mate window inclusively', () => {
    expect(formatEval(0)).toBe('+0.00');
    expect(formatEval(120)).toBe('+1.20');
    expect(formatEval(-35)).toBe('-0.35');
    // The mate window opens a full 100 cp below MATE_CP, and its edge is inside.
    expect(formatEval(MATE_CP - 100)).toBe('+M');
    expect(formatEval(-(MATE_CP - 100))).toBe('-M');
    // One centipawn further away from mate is still just a big score.
    expect(formatEval(MATE_CP - 101)).toBe('+98.99');
  });
});

describe('accuracy from a win drop', { tags: ['unit'] }, () => {
  it('curves down with the drop and clamps to 0-100', () => {
    // 103.1668 * e^(-0.04354 * 10) - 3.1669: the Lichess curve at a 10-point drop.
    expect(accuracyFromWinDrop(10)).toBeCloseTo(63.58, 1);
    // A bigger drop scores lower.
    expect(accuracyFromWinDrop(30)).toBeLessThan(accuracyFromWinDrop(10));
    // No drop scores essentially 100, and a negative drop is no drop at all.
    expect(accuracyFromWinDrop(0)).toBeCloseTo(100, 3);
    expect(accuracyFromWinDrop(-5)).toBeCloseTo(100, 3);
    // A catastrophic drop bottoms out at zero rather than going negative.
    expect(accuracyFromWinDrop(200)).toBe(0);
  });
});
