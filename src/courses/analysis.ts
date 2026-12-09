import { Chess } from 'chess.js';

import type { EngineSession, PositionEval, RawEngineLine } from '../engine/uci.js';
import { UserError } from '../errors.js';
import { illegalPositionReason, parseAlgebraic } from '../shared/moves.js';
import { formatSanLine } from '../shared/openings.js';
import type { EngineStatus } from '../shared/protocol.js';

/** The subset of EngineManager the course authoring endpoint needs. */
export interface PositionEngine {
  status(): EngineStatus;
  waitForEngine(): Promise<EngineSession>;
}

export interface AnalyzePositionInput {
  readonly fen: string;
  /** Optional SAN continuation, so a candidate move can be analysed in place. */
  readonly moves?: readonly string[];
  readonly depth?: number;
  readonly multipv?: number;
  /** How long to wait for a Stockfish install before giving up. */
  readonly waitSeconds?: number;
}

const MIN_DEPTH = 6;
const MAX_DEPTH = 24;
const DEFAULT_DEPTH = 14;
const MAX_MULTIPV = 3;
const DEFAULT_WAIT_SECONDS = 20;
const MAX_WAIT_SECONDS = 120;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Replay a UCI principal variation to SAN; stops at the first unusable move. */
function pvToSan(fen: string, pv: readonly string[]): string[] {
  const chess = new Chess(fen);
  const san: string[] = [];
  for (const uci of pv) {
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci.slice(4, 5) : undefined;
    try {
      const move = chess.move({
        from,
        to,
        ...(promotion === 'q' || promotion === 'r' || promotion === 'b' || promotion === 'n'
          ? { promotion }
          : {})
      });
      san.push(move.san);
    } catch {
      break;
    }
  }
  return san;
}

/** Engine scores are from the side to move; report them from White's side. */
function scoreText(line: Readonly<RawEngineLine>, whiteToMove: boolean): string {
  if (line.mate !== null) {
    const mover = whiteToMove ? 'White' : 'Black';
    const other = whiteToMove ? 'Black' : 'White';
    return line.mate > 0 ? `mate in ${line.mate} for ${mover}` : `mate in ${-line.mate} for ${other}`;
  }
  if (line.cp === null) return 'no score';
  const whiteCp = whiteToMove ? line.cp : -line.cp;
  const pawns = whiteCp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)} for White`;
}

/** A finished position has no search to run; describe the result instead. */
function finishedStatus(board: Readonly<Chess>): string | null {
  if (board.isCheckmate()) {
    const loser = board.turn() === 'w' ? 'White' : 'Black';
    return `checkmate — ${loser} is mated (${loser === 'White' ? 'Black' : 'White'} wins)`;
  }
  if (board.isStalemate()) return 'stalemate — draw';
  if (board.isInsufficientMaterial()) return 'draw — insufficient material';
  if (board.isDraw()) return 'draw — fifty-move rule or threefold repetition';
  return null;
}

/**
 * Analyse one position (optionally after a SAN continuation) and format the
 * result for an authoring agent: whose turn it is, the evaluation, the best move
 * in SAN, and the principal variation. Read-only; it never touches a game.
 */
export async function analyzePosition(
  engine: PositionEngine,
  input: Readonly<AnalyzePositionInput>
): Promise<string> {
  let fen: string;
  try {
    fen = new Chess(input.fen).fen();
  } catch {
    throw new UserError(`"${input.fen}" is not a valid FEN.`);
  }
  for (const [index, move] of (input.moves ?? []).entries()) {
    fen = parseAlgebraic(fen, move, `moves[${index}]`).fen;
  }

  // Stockfish exits on a position it considers impossible, taking the shared
  // session with it, so refuse the FEN while it is still a message to the author.
  const illegal = illegalPositionReason(fen);
  if (illegal) {
    throw new UserError(`Cannot analyse "${fen}": ${illegal}.`);
  }

  const board = new Chess(fen);
  const whiteToMove = board.turn() === 'w';

  const finished = finishedStatus(board);
  if (finished) {
    return [
      `Position: ${fen}`,
      `Turn: ${whiteToMove ? 'White' : 'Black'} to move`,
      `Status: ${finished}`,
      '',
      'No engine analysis: the game is already decided in this position.'
    ].join('\n');
  }

  const configuredDepth = engine.status().depth;
  const depth = clamp(
    input.depth ?? (configuredDepth > 0 ? configuredDepth : DEFAULT_DEPTH),
    MIN_DEPTH,
    MAX_DEPTH
  );
  const multipv = clamp(input.multipv ?? 1, 1, MAX_MULTIPV);
  const waitSeconds = clamp(
    input.waitSeconds ?? DEFAULT_WAIT_SECONDS,
    1,
    MAX_WAIT_SECONDS
  );

  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timerId = setTimeout(() => {
      resolve(null);
    }, waitSeconds * 1_000);
  });
  let session: EngineSession | null;
  try {
    session = await Promise.race([engine.waitForEngine(), timeout]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new UserError(`Stockfish is not available: ${message}`);
  } finally {
    clearTimeout(timerId);
  }
  if (session === null) {
    const status = engine.status();
    throw new UserError(
      status.phase === 'installing'
        ? `Stockfish is still installing (${status.download?.percent ?? 0}%). Retry in a moment.`
        : `Stockfish is not ready (${status.phase}): ${status.error ?? 'no engine configured'}.`
    );
  }

  const analysed: PositionEval = await session.analyze(fen, { depth, multipv });
  if (analysed.lines.length === 0) {
    throw new UserError('The engine returned no analysis for that position.');
  }

  const lines = analysed.lines.toSorted((a, b) => a.multipv - b.multipv);
  const best = lines[0];
  const bestSan = best ? (pvToSan(fen, best.pv)[0] ?? null) : null;
  const bestLabel = bestSan ?? analysed.bestMoveUci ?? 'none';
  const bestUci = bestSan && analysed.bestMoveUci ? ` (${analysed.bestMoveUci})` : '';

  const header = [
    `Position: ${fen}`,
    `Turn: ${whiteToMove ? 'White' : 'Black'} to move`,
    `Engine: ${session.engineName} · depth ${analysed.depth} · ${lines.length} ${
      lines.length === 1 ? 'line' : 'lines'
    }`,
    '',
    `Evaluation: ${best ? scoreText(best, whiteToMove) : 'unknown'}`,
    `Best move: ${bestLabel}${bestUci}`
  ];

  if (lines.length > 1) {
    header.push('', 'Alternatives (White\'s point of view):');
    for (const line of lines) {
      const san = pvToSan(fen, line.pv);
      const first = san[0] ?? '?';
      header.push(
        `${line.multipv}. ${scoreText(line, whiteToMove)} — ${first}`,
        `   ${formatSanLine(san, whiteToMove ? 'white' : 'black')}`
      );
    }
  } else if (best) {
    const san = pvToSan(fen, best.pv);
    header.push('', `Line: ${formatSanLine(san, whiteToMove ? 'white' : 'black')}`);
  }

  return header.join('\n');
}
