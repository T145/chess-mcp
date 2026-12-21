import { describe, expect, it } from 'vitest';

import { shuffledOptions } from '../src/lib/quizOrder';

describe('shuffling multiple-choice options', { tags: ['unit'] }, () => {
  it('keeps every option exactly once and leaves the authored list alone', () => {
    const authored = ['a', 'b', 'c', 'd', 'e'];
    const shuffled = shuffledOptions(authored, () => 0.42);

    expect(shuffled).toHaveLength(authored.length);
    for (const option of authored) {
      expect(shuffled.filter((item) => item === option)).toHaveLength(1);
    }
    expect(authored).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('never leaves the authored order in place, even when the draw does', () => {
    // 0 always takes the first slot left, which rebuilds the authored order.
    expect(shuffledOptions(['a', 'b', 'c'], () => 0)).toEqual(['b', 'c', 'a']);
    expect(shuffledOptions(['yes', 'no'], () => 0)).toEqual(['no', 'yes']);
  });

  it('shuffles when the draw picks from the back', () => {
    // 0.99 takes the last slot left each time: c, b, a.
    expect(shuffledOptions(['a', 'b', 'c'], () => 0.99)).toEqual(['c', 'b', 'a']);
  });

  it('leaves a single option alone', () => {
    expect(shuffledOptions(['only'], () => 0)).toEqual(['only']);
  });
});
