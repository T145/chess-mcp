import { describe, expect, it } from 'vitest';

import {
  accuracyFromWinDrop,
  formatEval,
  isWinningMate,
  MATE_CP,
  MATE_WINDOW,
  mateDistance,
  mateScore
} from '../src/shared/eval.js';

describe('formatting an engine score', { tags: ['unit'] }, () => {
  it('prints pawns with a sign, and marks the mate window inclusively', () => {
    expect(formatEval(0)).toBe('+0.00');
    expect(formatEval(120)).toBe('+1.20');
    expect(formatEval(-35)).toBe('-0.35');
    // Mate scores name the distance in moves below the sentinel.
    expect(formatEval(mateScore(3, true))).toBe('+M3');
    expect(formatEval(mateScore(3, false))).toBe('-M3');
    // The mate window opens a full MATE_WINDOW below MATE_CP, and its edge is inside.
    expect(formatEval(mateScore(MATE_WINDOW, true))).toBe(`+M${MATE_WINDOW}`);
    expect(formatEval(MATE_CP - MATE_WINDOW - 1)).toBe('+98.99');
    // A bare sentinel (already mated, or a review saved before distances) has no number.
    expect(formatEval(MATE_CP)).toBe('+M');
    expect(formatEval(-MATE_CP)).toBe('-M');
  });

  it('encodes and decodes mate distances inside the mate window', () => {
    expect(mateScore(1, true)).toBe(MATE_CP - 1);
    expect(mateScore(4, false)).toBe(-(MATE_CP - 4));
    // Distances beyond the window clamp so the score stays recognisably a mate.
    expect(mateScore(MATE_WINDOW + 50, true)).toBe(MATE_CP - MATE_WINDOW);

    expect(mateDistance(mateScore(4, true))).toBe(4);
    expect(mateDistance(mateScore(4, false))).toBe(4);
    expect(mateDistance(MATE_CP)).toBe(0);
    expect(mateDistance(120)).toBeNull();

    expect(isWinningMate(mateScore(2, true))).toBe(true);
    expect(isWinningMate(mateScore(2, false))).toBe(false);
    expect(isWinningMate(500)).toBe(false);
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
