import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useMediaQuery } from '../src/lib/useMediaQuery';

interface MediaFixture {
  matches: boolean;
  readonly listeners: Set<() => void>;
}

/** A bare `matchMedia` stand-in: the hook only reads `matches` and listens. */
function stubMatchMedia(initial: boolean): MediaFixture {
  const fixture: MediaFixture = { matches: initial, listeners: new Set() };
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return fixture.matches;
    },
    media: query,
    onchange: null,
    addEventListener: (_event: string, listener: () => void) => {
      fixture.listeners.add(listener);
    },
    removeEventListener: (_event: string, listener: () => void) => {
      fixture.listeners.delete(listener);
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false
  }));
  return fixture;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the media query hook', { tags: ['component'] }, () => {
  it('reports the current match and follows changes', () => {
    const fixture = stubMatchMedia(false);
    const { result } = renderHook(() => useMediaQuery('(min-width: 60rem)'));

    expect(result.current).toBe(false);

    act(() => {
      fixture.matches = true;
      for (const listener of fixture.listeners) listener();
    });
    expect(result.current).toBe(true);
  });

  it('stops listening when the view unmounts', () => {
    const fixture = stubMatchMedia(true);
    const { unmount } = renderHook(() => useMediaQuery('(min-width: 60rem)'));
    expect(fixture.listeners.size).toBe(1);

    unmount();

    expect(fixture.listeners.size).toBe(0);
  });
});
