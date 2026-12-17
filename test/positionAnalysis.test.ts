import { describe, expect, it } from 'vitest';

import { analyzePosition, type PositionEngine } from '../src/courses/analysis.js';
import type { EngineSession, PositionEval, RawEngineLine } from '../src/engine/uci.js';
import type { EngineStatus } from '../src/shared/protocol.js';

const AFTER_NG5 = 'r1bqkbnr/pp1npppp/2p5/6N1/3P4/8/PPP2PPP/R1BQKBNR b KQkq - 2 5';
const AFTER_NH6 = 'r1bqkb1r/pp1npppp/2p4n/6N1/3P4/8/PPP2PPP/R1BQKBNR w KQkq - 3 6';
const CHECKMATE = '6k1/3q2pp/1Q3p2/p3p3/3P4/6B1/PP3PPP/2r3K1 w - - 0 28';
const STALEMATE = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';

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

interface FakeEngine extends PositionEngine {
  readonly calls: Array<{ fen: string; depth: number; multipv: number }>;
}

function fakeEngine(
  options: {
    readonly lines?: (fen: string) => RawEngineLine[];
    readonly status?: Partial<EngineStatus>;
    readonly rejectWait?: string;
    /** Simulate an install in progress: the wait never settles. */
    readonly pendingWait?: boolean;
  } = {}
): FakeEngine {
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
          const lines = options.lines?.(fen) ?? [];
          return Promise.resolve({
            bestMoveUci: lines[0]?.pv[0] ?? null,
            lines,
            depth: settings.depth
          });
        },
        dispose: () => Promise.resolve()
      });
    }
  };
}

function line(patch: Readonly<Partial<RawEngineLine>> = {}): RawEngineLine {
  return { multipv: 1, cp: -39, mate: null, pv: [], depth: 16, bound: false, ...patch };
}

describe('analyzePosition', { tags: ['unit'] }, () => {
  it('describes a finished position instead of searching it', async () => {
    const engine = fakeEngine();

    const mate = await analyzePosition(engine, { fen: CHECKMATE });
    expect(mate).toContain('Status: checkmate — White is mated (Black wins)');
    expect(mate).toContain('No engine analysis');

    const stale = await analyzePosition(engine, { fen: STALEMATE });
    expect(stale).toContain('Status: stalemate — draw');

    expect(engine.calls).toHaveLength(0);
  });

  it('reports White-POV scores, the best move in SAN and the PV', async () => {
    const engine = fakeEngine({ lines: () => [line({ pv: ['g8f6', 'g1f3', 'e7e6'] })] });
    const text = await analyzePosition(engine, { fen: AFTER_NG5, depth: 16 });

    expect(text).toContain('Turn: Black to move');
    expect(text).toContain('Engine: Fakefish · depth 16 · 1 line');
    expect(text).toContain('Evaluation: +0.39 for White');
    expect(text).toContain('Best move: Ngf6 (g8f6)');
    expect(text).toContain('Line: 1... Ngf6 2. N1f3 e6');
    expect(engine.calls[0]).toMatchObject({ depth: 16, multipv: 1 });
  });

  it('prints a plus sign for a dead-equal evaluation', async () => {
    // Exactly level is still "plus zero": the sign tells the reader the score is
    // from White's side, not that White is worse.
    const engine = fakeEngine({ lines: () => [line({ cp: 0 })] });
    const text = await analyzePosition(engine, { fen: AFTER_NG5 });

    expect(text).toContain('Evaluation: +0.00 for White');
  });

  it('lists MultiPV lines in order and renders mate scores', async () => {
    const engine = fakeEngine({
      lines: () => [
        line({ multipv: 2, cp: -10, pv: ['h7h6'] }),
        line({ multipv: 1, mate: 3, pv: ['g8f6'] })
      ]
    });
    const text = await analyzePosition(engine, { fen: AFTER_NG5, multipv: 2 });

    expect(text).toContain("Alternatives (White's point of view)");
    expect(text).toContain('mate in 3 for Black');
    // Sorted by multipv even though the engine reported line 2 first.
    expect(text.indexOf('1. ')).toBeLessThan(text.indexOf('2. '));
    expect(text).not.toContain('Line: 1...');
  });

  it('applies a SAN continuation and clamps the search options', async () => {
    const engine = fakeEngine({ lines: () => [line({ pv: ['g1f3'] })] });
    await analyzePosition(engine, {
      fen: AFTER_NG5,
      moves: ['Nh6'],
      depth: 99,
      multipv: 9
    });

    expect(engine.calls[0]).toMatchObject({ fen: AFTER_NH6, depth: 24, multipv: 3 });
  });

  it('rejects bad input and unavailable engines with actionable messages', async () => {
    const engine = fakeEngine();

    await expect(analyzePosition(engine, { fen: 'nope' })).rejects.toThrow(/valid FEN/iu);
    await expect(analyzePosition(engine, { fen: AFTER_NG5, moves: ['g8f6'] })).rejects.toThrow(
      /algebraic/iu
    );
    await expect(analyzePosition(engine, { fen: AFTER_NG5, moves: ['Ng8f6'] })).rejects.toThrow(
      /long algebraic/iu
    );
    await expect(analyzePosition(engine, { fen: AFTER_NG5, moves: ['Qd8h4'] })).rejects.toThrow(
      /algebraic/iu
    );

    await expect(
      analyzePosition(fakeEngine({ rejectWait: 'no binary' }), { fen: AFTER_NG5 })
    ).rejects.toThrow(/Stockfish is not available: no binary/iu);

    await expect(
      analyzePosition(fakeEngine({ status: { phase: 'installing' }, pendingWait: true }), {
        fen: AFTER_NG5,
        waitSeconds: 1
      })
    ).rejects.toThrow(/installing/iu);

    await expect(analyzePosition(engine, { fen: AFTER_NG5 })).rejects.toThrow(/no analysis/iu);
  });

  it('refuses a position that cannot arise in a legal game', async () => {
    const engine = fakeEngine();
    // The g8-knight never left, so Black has three knights: 33 men on the board.
    const impossible = 'r1bqk1nr/pppp2pp/2n2n2/2b1pp2/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 2 6';
    await expect(analyzePosition(engine, { fen: impossible })).rejects.toThrow(
      /black has 17 men on the board/iu
    );
    // White to move while Black is in check: a king that could already be taken.
    await expect(
      analyzePosition(engine, { fen: '4k3/8/8/8/8/8/8/4R1K1 w - - 0 1' })
    ).rejects.toThrow(/black king on e8 can be captured/iu);
    // Nothing reached the engine, so the session is still good for the next call.
    expect(engine.calls).toHaveLength(0);
  });
});
