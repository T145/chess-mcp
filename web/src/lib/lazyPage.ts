import { lazy } from 'react';

import { clearChunkReloadGuard, isChunkLoadError, reloadForStaleChunk } from './chunkReload';

type LazyLoader = Parameters<typeof lazy>[0];
type LazyComponentType = LazyLoader extends () => Promise<{ default: infer T }> ? T : never;
type LazyOf<T extends LazyComponentType> = ReturnType<typeof lazy<T>>;

/**
 * React.lazy for route chunks. A rebuild replaces the asset hashes, so a tab
 * opened before the deploy fails to fetch its old chunk; reload once to pick
 * up the fresh bundle instead of letting the rejection unmount the whole app.
 */
export function lazyPage<T extends LazyComponentType>(
  factory: () => Promise<{ readonly default: T }>
): LazyOf<T> {
  return lazy<T>(async () => {
    try {
      const module = await factory();
      clearChunkReloadGuard();
      return module;
    } catch (error) {
      if (isChunkLoadError(error) && reloadForStaleChunk()) {
        // Stay in Suspense while the reload replaces the page.
        return new Promise<never>(() => {});
      }
      throw error;
    }
  });
}
