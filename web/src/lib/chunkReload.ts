const RELOAD_KEY = 'chess-mcp:chunk-reload';

/** True when an error is a failed dynamic import, as after a stale build. */
export function isChunkLoadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed|error loading dynamically imported module/iu.test(
      error.message
    )
  );
}

/**
 * Reload the page once per session so a tab opened before a rebuild fetches
 * the fresh index and asset hashes. Returns false when a reload was already
 * attempted, leaving the caller to surface the failure.
 */
export function reloadForStaleChunk(): boolean {
  try {
    if (window.sessionStorage.getItem(RELOAD_KEY) === '1') return false;
    window.sessionStorage.setItem(RELOAD_KEY, '1');
  } catch {
    // Storage unavailable: still try one reload.
  }
  window.location.reload();
  return true;
}

/** Allow the next stale-chunk error to reload after a lazy page loads. */
export function clearChunkReloadGuard(): void {
  try {
    window.sessionStorage.removeItem(RELOAD_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
