import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCopyToClipboard } from '../src/lib/useCopyToClipboard';

/** Replace the clipboard with a fixture, since happy-dom has no user gesture. */
function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText }
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the clipboard hook', { tags: ['component'] }, () => {
  it('writes the text, remembers the key, and forgets it after the window', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    stubClipboard(writeText);
    const { result } = renderHook(() => useCopyToClipboard(1_000));

    await act(async () => {
      await result.current.copy('invite text', 'invite');
    });

    expect(writeText).toHaveBeenCalledWith('invite text');
    expect(result.current.copiedKey).toBe('invite');

    act(() => {
      vi.advanceTimersByTime(1_000);
    });

    expect(result.current.copiedKey).toBeNull();
  });

  it('ignores empty text instead of clearing a live confirmation', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    stubClipboard(writeText);
    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      await result.current.copy('keep me', 'a');
      await result.current.copy(null);
      await result.current.copy('');
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(result.current.copiedKey).toBe('a');
  });

  it('clears the confirmation when the browser rejects the write', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      await result.current.copy('text', 'invite');
    });

    expect(result.current.copiedKey).toBeNull();
  });

  it('keeps the last key when an older copy window expires', async () => {
    stubClipboard(() => Promise.resolve());
    const { result } = renderHook(() => useCopyToClipboard(1_000));

    await act(async () => {
      await result.current.copy('first', 'a');
      await result.current.copy('second', 'b');
    });
    expect(result.current.copiedKey).toBe('b');

    // The first copy's timer fires while the second confirmation is showing.
    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(result.current.copiedKey).toBe('b');
  });
});
