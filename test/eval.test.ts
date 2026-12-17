import { describe, expect, it } from 'vitest';

import { formatEval, MATE_CP } from '../src/shared/eval.js';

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
