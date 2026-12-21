import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearSavedOrder,
  orderedOptions,
  saveOrder,
  savedOrder,
  shuffledOptions
} from '../src/lib/quizOrder';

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

describe('remembering the order after a wrong answer', { tags: ['unit'] }, () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('reorders options by the remembered ids', () => {
    const options = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

    expect(orderedOptions(options, ['c', 'a', 'b'])?.map((option) => option.id)).toEqual([
      'c',
      'a',
      'b'
    ]);
  });

  it('rejects a remembered order that no longer matches the question', () => {
    const options = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

    expect(orderedOptions(options, ['c', 'a'])).toBeNull();
    expect(orderedOptions(options, ['c', 'a', 'a'])).toBeNull();
    expect(orderedOptions(options, ['c', 'a', 'z'])).toBeNull();
  });

  it('round-trips the order per course and quiz and clears it', () => {
    expect(savedOrder('course-1', 'q1')).toBeNull();
    saveOrder('course-1', 'q1', ['c', 'a', 'b']);
    saveOrder('course-1', 'q2', ['b', 'a']);

    expect(savedOrder('course-1', 'q1')).toEqual(['c', 'a', 'b']);
    expect(savedOrder('course-1', 'q2')).toEqual(['b', 'a']);
    expect(savedOrder('course-2', 'q1')).toBeNull();

    clearSavedOrder('course-1', 'q1');
    expect(savedOrder('course-1', 'q1')).toBeNull();
    expect(savedOrder('course-1', 'q2')).toEqual(['b', 'a']);
  });

  it('ignores a malformed saved order', () => {
    window.localStorage.setItem('chess-mcp:quiz-order:course-1:q1', '{"not":"a list"}');
    expect(savedOrder('course-1', 'q1')).toBeNull();

    window.localStorage.setItem('chess-mcp:quiz-order:course-1:q1', '[1,2]');
    expect(savedOrder('course-1', 'q1')).toBeNull();

    window.localStorage.setItem('chess-mcp:quiz-order:course-1:q1', 'not json');
    expect(savedOrder('course-1', 'q1')).toBeNull();
  });
});
