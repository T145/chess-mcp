import { useEffect, useState } from 'react';

import type { TablebaseProbe } from '../../../src/shared/tablebase';
import { api } from './api';
import { errorMessage } from './errors';

export interface TablebaseState {
  readonly tablebase: TablebaseProbe | null;
  readonly loading: boolean;
  readonly error: string | null;
}

interface Settled {
  readonly fen: string;
  readonly tablebase: TablebaseProbe | null;
  readonly error: string | null;
}

/**
 * Probe the tablebase when `enabled` (the position has seven pieces or fewer).
 * Changing `fen` aborts the previous probe and drops its late answer.
 */
export function useTablebase(fen: string, enabled: boolean): TablebaseState {
  const [settled, setSettled] = useState<Settled>({
    fen: '',
    tablebase: null,
    error: null
  });

  useEffect(() => {
    if (!enabled) return () => {};
    let active = true;
    void (async () => {
      try {
        const { tablebase } = await api.getTablebase(fen);
        if (active) setSettled({ fen, tablebase, error: null });
      } catch (cause: unknown) {
        if (!active) return;
        setSettled({ fen, tablebase: null, error: errorMessage(cause) });
      }
    })();
    return () => {
      active = false;
    };
  }, [fen, enabled]);

  const current = enabled && settled.fen === fen ? settled : null;
  return {
    tablebase: current?.tablebase ?? null,
    loading: enabled && current === null,
    error: current?.error ?? null
  };
}
