import { Chess } from 'chess.js';

import { awaitEngine, type EngineSource } from '../engine/awaitEngine.js';
import type { PositionEval, RawEngineLine } from '../engine/uci.js';
import { UserError } from '../errors.js';
import type {
  AnalysisLine,
  AnalysisRequest,
  FinishedPosition,
  PositionAnalysis
} from '../shared/analysis.js';
import { illegalPositionReason } from '../shared/moves.js';
import type { Color } from '../shared/protocol.js';

/** The board deepens from move 1 to this target, one reported step at a time. */
const MIN_DEPTH = 1;
const MAX_DEPTH = 50;
const DEFAULT_DEPTH = 50;
const MAX_MULTIPV = 5;
const DEFAULT_MULTIPV = 3;
/** Cap on one search: reaching depth 50 normally ends it long before this. */
const SEARCH_MOVETIME_MS = 10 * 60 * 1_000;
/** How long a request waits for an engine install before reporting it is busy. */
const DEFAULT_WAIT_SECONDS = 8;

export interface StreamAnalysisOptions {
  /** How long to wait for a running Stockfish install; tests pass a fraction. */
  readonly waitSeconds?: number;
  /** Aborting stops the search; the promise settles with the lines found so far. */
  readonly signal?: AbortSignal;
}

interface PreparedPosition {
  readonly fen: string;
  readonly turn: Color;
  readonly finished: FinishedPosition | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Why a position is already decided, or null while a search is meaningful. */
function finishedPosition(board: Readonly<Chess>): FinishedPosition | null {
  if (board.isCheckmate()) return 'checkmate';
  if (board.isStalemate()) return 'stalemate';
  if (board.isDraw()) return 'draw';
  return null;
}

/** Normalise the FEN and refuse positions Stockfish would die on. */
function preparePosition(fen: string): PreparedPosition {
  let board: Chess;
  try {
    board = new Chess(fen);
  } catch {
    throw new UserError(`"${fen}" is not a valid FEN.`);
  }
  const normalized = board.fen();
  // Stockfish exits on a position it considers impossible, so refuse it while
  // the answer is still a message rather than a dead engine session.
  const illegal = illegalPositionReason(normalized);
  if (illegal) throw new UserError(`Cannot analyse "${normalized}": ${illegal}.`);
  return {
    fen: normalized,
    turn: board.turn() === 'w' ? 'white' : 'black',
    finished: finishedPosition(board)
  };
}

function toLines(lines: readonly RawEngineLine[]): AnalysisLine[] {
  return lines
    .toSorted((a, b) => a.multipv - b.multipv)
    .map((line) => ({ multipv: line.multipv, cp: line.cp, mate: line.mate, pv: [...line.pv] }));
}

function snapshot(
  prepared: Readonly<PreparedPosition>,
  engineName: string,
  result: Readonly<PositionEval>
): PositionAnalysis {
  return {
    fen: prepared.fen,
    turn: prepared.turn,
    engineName,
    depth: result.depth,
    finished: null,
    lines: toLines(result.lines)
  };
}

/**
 * Search one position for the analysis board, calling `onUpdate` with a
 * snapshot each time the engine deepens. Lines stay scored from the side to
 * move so the client can show them from White's side. A finished position is
 * reported once without a search. Aborting `signal` stops the search and
 * resolves with the deepest snapshot seen.
 */
export async function streamAnalysis(
  engine: Readonly<EngineSource>,
  input: Readonly<AnalysisRequest>,
  onUpdate: (analysis: Readonly<PositionAnalysis>) => void,
  options: Readonly<StreamAnalysisOptions> = {}
): Promise<PositionAnalysis> {
  const prepared = preparePosition(input.fen);
  const status = engine.status();
  if (prepared.finished !== null) {
    const done: PositionAnalysis = {
      fen: prepared.fen,
      turn: prepared.turn,
      engineName: status.name ?? 'Stockfish',
      depth: 0,
      finished: prepared.finished,
      lines: []
    };
    onUpdate(done);
    return done;
  }

  const depth = clamp(input.depth ?? DEFAULT_DEPTH, MIN_DEPTH, MAX_DEPTH);
  const multipv = clamp(input.multipv ?? DEFAULT_MULTIPV, 1, MAX_MULTIPV);
  const signal = options.signal;
  const session = await awaitEngine(engine, options.waitSeconds ?? DEFAULT_WAIT_SECONDS);
  const report = (result: Readonly<PositionEval>): PositionAnalysis => {
    const next = snapshot(prepared, session.engineName, result);
    onUpdate(next);
    return next;
  };

  const analysed = await session.analyze(prepared.fen, {
    depth,
    multipv,
    movetimeMs: SEARCH_MOVETIME_MS,
    ...(signal ? { signal } : {}),
    onUpdate: (partial) => {
      if (signal?.aborted === true || partial.lines.length === 0) return;
      report(partial);
    }
  });
  if (analysed.lines.length > 0) {
    return signal?.aborted === true
      ? snapshot(prepared, session.engineName, analysed)
      : report(analysed);
  }
  if (signal?.aborted === true) return snapshot(prepared, session.engineName, analysed);
  throw new UserError('The engine returned no analysis for that position.');
}
