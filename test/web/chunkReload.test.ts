import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clearChunkReloadGuard,
  isChunkLoadError,
  reloadForStaleChunk
} from '../../web/src/lib/chunkReload.js';

function stubWindow(): { readonly reload: ReturnType<typeof vi.fn> } {
  const values = new Map<string, string>();
  const reload = vi.fn<() => void>();
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      }
    },
    location: { reload }
  });
  return { reload };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('stale chunk recovery', { tags: ['unit'] }, () => {
  it('recognises dynamic import failures across browsers', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: x'))).toBe(
      true
    );
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Boom'))).toBe(false);
    expect(isChunkLoadError('not an error')).toBe(false);
  });

  it('reloads once, then lets the caller surface the failure', () => {
    const { reload } = stubWindow();

    expect(reloadForStaleChunk()).toBe(true);
    expect(reloadForStaleChunk()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    clearChunkReloadGuard();
    expect(reloadForStaleChunk()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
