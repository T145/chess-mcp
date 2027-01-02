import { useEffect, useState } from 'react';

import type { ExplorerResponse } from '../../../src/shared/explorer';
import { api } from './api';
import { errorMessage } from './errors';

export interface ExplorerState {
  /** The latest statistics loaded, kept visible while the next position loads. */
  readonly explorer: ExplorerResponse | null;
  readonly loading: boolean;
  /** The request itself failed (as opposed to the remote masters lookup). */
  readonly error: string | null;
}

interface Settled {
  readonly fen: string;
  readonly explorer: ExplorerResponse | null;
  readonly error: string | null;
}

/** Load explorer statistics whenever `fen` changes; stale responses are dropped. */
export function useExplorer(fen: string): ExplorerState {
  const [settled, setSettled] = useState<Settled>({
    fen: '',
    explorer: null,
    error: null
  });

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const explorer = await api.getExplorer(fen);
        if (active) setSettled({ fen, explorer, error: null });
      } catch (cause: unknown) {
        if (!active) return;
        setSettled((current) => ({ fen, explorer: current.explorer, error: errorMessage(cause) }));
      }
    })();
    return () => {
      active = false;
    };
  }, [fen]);

  const current = settled.fen === fen;
  return {
    explorer: settled.explorer,
    loading: !current,
    error: current ? settled.error : null
  };
}
