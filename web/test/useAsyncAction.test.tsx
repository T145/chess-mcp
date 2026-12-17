import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useAsyncAction } from '../src/lib/useAsyncAction';

/** A promise that a test resolves by hand, so the in-flight state is observable. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return {
    promise,
    resolve: (value: T) => {
      settle(value);
    }
  };
}

describe('the async action helper', { tags: ['component'] }, () => {
  it('is busy while the action runs and returns its value', async () => {
    const { result } = renderHook(() => useAsyncAction());
    const gate = deferred<string>();
    let outcome = Promise.resolve<string | undefined>('never started');

    act(() => {
      outcome = result.current.run(() => gate.promise);
    });
    expect(result.current.busy).toBe(true);

    await act(async () => {
      gate.resolve('done');
      await outcome;
    });

    expect(await outcome).toBe('done');
    expect(result.current.busy).toBe(false);
  });

  it('surfaces a failure as a message and resolves undefined', async () => {
    const { result } = renderHook(() => useAsyncAction());
    let outcome: string | undefined = 'unset';

    await act(async () => {
      outcome = await result.current.run<string>(async () => {
        await Promise.resolve();
        throw new Error('seat is taken');
      });
    });

    expect(outcome).toBeUndefined();
    expect(result.current.error).toBe('seat is taken');
    expect(result.current.busy).toBe(false);
  });

  it('clears the previous failure when the next action starts', async () => {
    const { result } = renderHook(() => useAsyncAction());

    await act(async () => {
      await result.current.run(async () => {
        await Promise.resolve();
        throw new Error('first failure');
      });
    });
    expect(result.current.error).toBe('first failure');

    await act(async () => {
      await result.current.run(() => Promise.resolve());
    });
    expect(result.current.error).toBeNull();
  });

  it('lets the caller set or clear the message directly', () => {
    const { result } = renderHook(() => useAsyncAction());

    act(() => {
      result.current.setError('copied by hand');
    });
    expect(result.current.error).toBe('copied by hand');

    act(() => {
      result.current.setError(null);
    });
    expect(result.current.error).toBeNull();
  });
});
