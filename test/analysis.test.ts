import { describe, expect, it } from 'vitest';

import { streamAnalysis } from '../src/analysis/service.js';
import type { EngineSource } from '../src/engine/awaitEngine.js';
import type { EngineSession, PositionEval, RawEngineLine } from '../src/engine/uci.js';
import { analysisLineCp } from '../src/shared/analysis.js';
import { MATE_CP } from '../src/shared/eval.js';
import type { EngineStatus } from '../src/shared/protocol.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_NG5 = 'r1bqkbnr/pp1npppp/2p5/6N1/3P4/8/PPP2PPP/R1BQKBNR b KQkq - 2 5';
const CHECKMATE = '6k1/3q2pp/1Q3p2/p3p3/3P4/6B1/PP3PPP/2r3K1 w - - 0 28';
const STALEMATE = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
const BARE_KINGS = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';

function availableStatus(patch: Readonly<Partial<EngineStatus>> = {}): EngineStatus {
  return {
    phase: 'available',
    name: 'Fakefish',
    version: null,
    path: null,
    managed: false,
    depth: 14,
    download: null,
    error: null,
    ...patch
  };
}

interface FakeEngine extends EngineSource {
  readonly calls: Array<{ fen: string; depth: number; multipv: number }>;
}

function evaluate(lines: readonly RawEngineLine[]): PositionEval {
  return {
    bestMoveUci: lines[0]?.pv[0] ?? null,
    lines,
    depth: lines.reduce((max, entry) => Math.max(max, entry.depth), 0)
  };
}

interface FakeEngineOptions {
  readonly lines?: (fen: string) => readonly RawEngineLine[];
  /** Snapshots streamed through `onUpdate` before the final result. */
  readonly progress?: readonly (readonly RawEngineLine[])[];
  /** Never finish by itself: resolve only when the signal aborts. */
  readonly waitForAbort?: boolean;
  readonly status?: Partial<EngineStatus>;
  readonly rejectWait?: string;
  /** Simulate an install in progress: the wait never settles. */
  readonly pendingWait?: boolean;
}

function fakeEngine(options: Readonly<FakeEngineOptions> = {}): FakeEngine {
  const calls: Array<{ fen: string; depth: number; multipv: number }> = [];
  return {
    calls,
    status: () => availableStatus(options.status ?? {}),
    waitForEngine: (): Promise<EngineSession> => {
      if (options.pendingWait) return new Promise<EngineSession>(() => {});
      if (options.rejectWait) return Promise.reject(new Error(options.rejectWait));
      return Promise.resolve({
        engineName: 'Fakefish',
        alive: true,
        analyze: (fen, settings): Promise<PositionEval> => {
          calls.push({ fen, depth: settings.depth, multipv: settings.multipv ?? 1 });
          for (const partial of options.progress ?? []) settings.onUpdate?.(evaluate(partial));
          const finalLines = options.lines?.(fen) ?? [];
          if (options.waitForAbort) {
            return new Promise<PositionEval>((resolve) => {
              settings.signal?.addEventListener(
                'abort',
                () => {
                  resolve(evaluate(finalLines));
                },
                { once: true }
              );
            });
          }
          return Promise.resolve(evaluate(finalLines));
        },
        dispose: () => Promise.resolve()
      });
    }
  };
}

function line(patch: Readonly<Partial<RawEngineLine>> = {}): RawEngineLine {
  return { multipv: 1, cp: -39, mate: null, pv: [], depth: 16, bound: false, ...patch };
}

describe('streamAnalysis', { tags: ['unit'] }, () => {
  it('streams the lines in MultiPV order and reports each depth step', async () => {
    const engine = fakeEngine({
      progress: [
        [line({ depth: 8, cp: -30, pv: ['g8f6'] })],
        [
          line({ depth: 12, cp: 15, multipv: 2, pv: ['h7h6'] }),
          line({ depth: 12, cp: -35, pv: ['g8f6'] })
        ]
      ],
      lines: () => [
        line({ multipv: 2, depth: 16, cp: 15, pv: ['h7h6'] }),
        line({ depth: 16, cp: -39, pv: ['g8f6', 'g1f3'] })
      ]
    });
    const updates: Array<{ depth: number; lines: number }> = [];

    const final = await streamAnalysis(engine, { fen: AFTER_NG5 }, (snapshot) => {
      updates.push({ depth: snapshot.depth, lines: snapshot.lines.length });
    });

    expect(updates).toEqual([
      { depth: 8, lines: 1 },
      { depth: 12, lines: 2 },
      { depth: 16, lines: 2 }
    ]);
    expect(final).toEqual({
      fen: AFTER_NG5,
      turn: 'black',
      engineName: 'Fakefish',
      depth: 16,
      finished: null,
      lines: [
        { multipv: 1, cp: -39, mate: null, pv: ['g8f6', 'g1f3'] },
        { multipv: 2, cp: 15, mate: null, pv: ['h7h6'] }
      ]
    });
    // The board deepens to depth 50 with three lines by default.
    expect(engine.calls).toEqual([{ fen: AFTER_NG5, depth: 50, multipv: 3 }]);
  });

  it('normalises the FEN and clamps depth and MultiPV to the board limits', async () => {
    const engine = fakeEngine({ lines: () => [line({ pv: ['e2e4'] })] });

    await streamAnalysis(engine, { fen: START, depth: 99, multipv: 9 }, () => {});
    await streamAnalysis(engine, { fen: START, depth: 0, multipv: 0 }, () => {});

    expect(engine.calls[0]).toMatchObject({ depth: 50, multipv: 5 });
    expect(engine.calls[1]).toMatchObject({ depth: 1, multipv: 1 });
  });

  it('reports a finished position once without searching it', async () => {
    const engine = fakeEngine();
    const reports: string[] = [];
    const record = (analysis: { readonly finished: string | null }): void => {
      reports.push(String(analysis.finished));
    };

    const mate = await streamAnalysis(engine, { fen: CHECKMATE }, record);
    expect(mate).toMatchObject({ finished: 'checkmate', lines: [], depth: 0, turn: 'white' });
    expect(reports).toEqual(['checkmate']);

    const stale = await streamAnalysis(engine, { fen: STALEMATE }, record);
    expect(stale).toMatchObject({ finished: 'stalemate', lines: [], turn: 'black' });

    const bare = await streamAnalysis(engine, { fen: BARE_KINGS }, record);
    expect(bare).toMatchObject({ finished: 'draw', lines: [] });
    expect(reports).toEqual(['checkmate', 'stalemate', 'draw']);
    expect(engine.calls).toHaveLength(0);
  });

  it('refuses an invalid or impossible position before touching the engine', async () => {
    const engine = fakeEngine();

    await expect(streamAnalysis(engine, { fen: 'nope' }, () => {})).rejects.toThrow(/valid FEN/iu);
    // The g8-knight never left, so Black has three knights: 33 men on the board.
    const impossible = 'r1bqk1nr/pppp2pp/2n2n2/2b1pp2/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 2 6';
    await expect(streamAnalysis(engine, { fen: impossible }, () => {})).rejects.toThrow(
      /black has 17 men on the board/iu
    );
    // White to move while Black is in check: a king that could already be taken.
    await expect(
      streamAnalysis(engine, { fen: '4k3/8/8/8/8/8/8/4R1K1 w - - 0 1' }, () => {})
    ).rejects.toThrow(/black king on e8 can be captured/iu);
    expect(engine.calls).toHaveLength(0);
  });

  it('reports an unavailable engine and an install still running', async () => {
    await expect(
      streamAnalysis(fakeEngine({ rejectWait: 'no binary' }), { fen: START }, () => {})
    ).rejects.toThrow(/Stockfish is not available: no binary/iu);

    await expect(
      streamAnalysis(
        fakeEngine({ status: { phase: 'installing' }, pendingWait: true }),
        { fen: START },
        () => {},
        { waitSeconds: 0.01 }
      )
    ).rejects.toThrow(/installing/iu);
  });

  it('rejects a search that returns no lines', async () => {
    await expect(streamAnalysis(fakeEngine(), { fen: START }, () => {})).rejects.toThrow(
      /no analysis/iu
    );
  });

  it('stops when the signal aborts and settles with the lines found so far', async () => {
    const engine = fakeEngine({
      waitForAbort: true,
      progress: [[line({ depth: 6, cp: 20, pv: ['e2e4'] })]],
      lines: () => [line({ depth: 9, cp: 24, pv: ['d2d4'] })]
    });
    const controller = new AbortController();
    const updates: number[] = [];

    const running = streamAnalysis(
      engine,
      { fen: START },
      (snapshot) => {
        updates.push(snapshot.depth);
      },
      { signal: controller.signal }
    );
    // Let the search start, then cancel the way a new board position does.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    controller.abort();
    const final = await running;

    expect(updates).toEqual([6]);
    expect(final.depth).toBe(9);
    expect(final.lines[0]?.pv).toEqual(['d2d4']);
  });
});

describe('analysisLineCp', { tags: ['unit'] }, () => {
  it('reads a centipawn score from White’s side', () => {
    expect(analysisLineCp(line({ cp: 31 }), 'white')).toBe(31);
    expect(analysisLineCp(line({ cp: 31 }), 'black')).toBe(-31);
    expect(analysisLineCp(line({ cp: null }), 'white')).toBeNull();
  });

  it('encodes mate scores in the review window from White’s side', () => {
    expect(analysisLineCp(line({ cp: null, mate: 3 }), 'white')).toBe(MATE_CP - 3);
    expect(analysisLineCp(line({ cp: null, mate: 3 }), 'black')).toBe(-(MATE_CP - 3));
    expect(analysisLineCp(line({ cp: null, mate: -2 }), 'black')).toBe(MATE_CP - 2);
  });
});
