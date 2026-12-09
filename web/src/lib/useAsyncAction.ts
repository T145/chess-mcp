import { useCallback, useState } from 'react';

import { errorMessage } from './errors';

interface AsyncAction {
  /** True while the action passed to `run` is in flight. */
  readonly busy: boolean;
  /** The last failure's message, cleared when the next action starts. */
  readonly error: string | null;
  readonly setError: (message: string | null) => void;
  /**
   * Run `action`, clearing the previous error and toggling `busy` around it.
   * Resolves to the action's value, or `undefined` when it threw (the message
   * is surfaced through `error`), so callers can bail without a try/catch.
   */
  readonly run: <T>(action: () => Promise<T>) => Promise<T | undefined>;
}

/**
 * The busy/error pair every async view action needs. Keeps the try/catch and
 * the "busy while in flight" bookkeeping in one place instead of repeating it
 * around each request.
 */
export function useAsyncAction(): AsyncAction {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T>(action: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await action();
    } catch (cause) {
      setError(errorMessage(cause));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}
