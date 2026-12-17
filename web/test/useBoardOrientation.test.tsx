import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useBoardOrientation } from '../src/lib/useBoardOrientation';

describe('the board orientation', { tags: ['component'] }, () => {
  it('starts from the side that was asked for', () => {
    const { result } = renderHook(() => useBoardOrientation('black'));

    expect(result.current.orientation).toBe('black');
  });

  it('flips between the two sides', () => {
    const { result } = renderHook(() => useBoardOrientation('white'));

    act(() => {
      result.current.flip();
    });
    expect(result.current.orientation).toBe('black');

    act(() => {
      result.current.flip();
    });
    expect(result.current.orientation).toBe('white');
  });

  it('accepts an explicit side, for a seat that changed', () => {
    const { result } = renderHook(() => useBoardOrientation('white'));

    act(() => {
      result.current.setOrientation('black');
    });

    expect(result.current.orientation).toBe('black');
  });
});
