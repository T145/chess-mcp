import { useEffect, useState } from 'react';

import type { PositionAnalysis } from '../../../src/shared/analysis';
import { api } from './api';
import { errorMessage } from './errors';

export interface PositionAnalysisState {
  /** The deepest engine verdict on the requested position so far. */
  readonly analysis: PositionAnalysis | null;
  /** True while the search for this position has not reported a snapshot yet. */
  readonly pending: boolean;
  readonly error: string | null;
}

interface Settled {
  readonly fen: string;
  readonly lines: number;
  readonly analysis: PositionAnalysis | null;
  readonly error: string | null;
}

/**
 * Search the position with the board engine whenever `fen` or the requested
 * line count changes. The engine streams a snapshot per depth step, so the
 * lines deepen while they are shown; changing either aborts the old search and
 * drops its late snapshots.
 */
export function usePositionAnalysis(
  fen: string,
  enabled: boolean,
  lines: number
): PositionAnalysisState {
  const [settled, setSettled] = useState<Settled>({
    fen: '',
    lines: 0,
    analysis: null,
    error: null
  });

  useEffect(() => {
    if (!enabled) return () => {};
    const controller = new AbortController();
    let active = true;
    api
      .analyzePosition(
        { fen, multipv: lines },
        (analysis) => {
          if (active) setSettled({ fen, lines, analysis, error: null });
        },
        controller.signal
      )
      .catch((cause: unknown) => {
        if (!active) return;
        setSettled({ fen, lines, analysis: null, error: errorMessage(cause) });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [fen, enabled, lines]);

  const current = settled.fen === fen && settled.lines === lines ? settled : null;
  return {
    analysis: current?.analysis ?? null,
    pending: enabled && current === null,
    error: current?.error ?? null
  };
}
