import { Chess } from 'chess.js';

import type { Color } from '../shared/protocol.js';
import type { PuzzleAttemptResult, PuzzleMove, PuzzleView } from '../shared/puzzles.js';

/** The outcome of a move check, before the caller attaches any rating update. */
export type PuzzleAttemptOutcome = Omit<PuzzleAttemptResult, 'rating'>;

const UCI_MOVE = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/u;

type Promotion = 'q' | 'r' | 'b' | 'n';

function isPromotion(value: string | undefined): value is Promotion {
  return value === 'q' || value === 'r' || value === 'b' || value === 'n';
}

export interface UciMove {
  readonly from: string;
  readonly to: string;
  readonly promotion?: Promotion;
}

/** Parse a UCI string such as `e2e4` or `e7e8q`, throwing on anything else. */
export function uciToMove(uci: string): UciMove {
  const match = UCI_MOVE.exec(uci.trim().toLowerCase());
  const from = match?.[1];
  const to = match?.[2];
  if (!from || !to) throw new Error(`Invalid UCI move: ${uci}`);
  const promotion = match?.[3];
  return {
    from,
    to,
    ...(isPromotion(promotion) ? { promotion } : {})
  };
}

/** The from/to half of a UCI move, or null when it cannot be parsed. */
export function puzzleMove(uci: string | null): PuzzleMove | null {
  if (!uci) return null;
  try {
    const move = uciToMove(uci);
    return { from: move.from, to: move.to };
  } catch {
    return null;
  }
}

/** One row of the Lichess puzzle CSV, before the setup move is applied. */
export interface LichessPuzzleRow {
  readonly id: string;
  readonly fen: string;
  /** Space-separated UCI; the first move is the opponent's setup move. */
  readonly moves: string;
  readonly rating: number;
  readonly popularity: number;
  readonly plays: number;
  readonly themes: string;
  readonly gameUrl: string;
  readonly openingTags: string;
}

/**
 * Split a Lichess puzzle CSV line. The fields never contain commas (themes are
 * space-separated and opening tags use underscores), so a plain split is safe.
 * The header line is rejected because its rating column is not a number.
 */
export function parseLichessCsvLine(line: string): LichessPuzzleRow | null {
  const trimmed = line.trim();
  if (trimmed.length === 0) return null;
  const fields = trimmed.split(',');
  if (fields.length < 10) return null;

  const id = fields[0];
  const fen = fields[1];
  const moves = fields[2];
  const rating = Number(fields[3]);
  const popularity = Number(fields[5] ?? 0);
  const plays = Number(fields[6] ?? 0);
  const themes = fields[7] ?? '';
  const gameUrl = fields[8] ?? '';
  const openingTags = fields[9] ?? '';

  if (!id || !fen || !moves || id === 'PuzzleId') return null;
  if (!Number.isInteger(rating) || rating < 0) return null;
  if (moves.split(' ').filter((move) => move.length > 0).length < 2) return null;

  return {
    id,
    fen,
    moves,
    rating,
    popularity: Number.isFinite(popularity) ? popularity : 0,
    plays: Number.isFinite(plays) ? plays : 0,
    themes,
    gameUrl,
    openingTags
  };
}

/** A puzzle normalized for storage: the solver is to move in `fen`. */
export interface StoredPuzzle {
  readonly id: string;
  /** Position after the opponent's setup move, with the solver to move. */
  readonly fen: string;
  /** Space-separated UCI solution, starting with the solver's first move. */
  readonly moves: string;
  readonly solver: Color;
  readonly rating: number;
  readonly themes: string;
  readonly openingTags: string;
  readonly gameUrl: string | null;
  readonly setupMove: string | null;
  readonly source: string;
}

/**
 * Turn a Lichess row into the internal shape by playing the opponent's setup
 * move. The remaining UCI moves alternate solver move, opponent reply, solver
 * move, ... so the solver is always the side to move.
 */
export function toStoredPuzzle(
  row: Readonly<LichessPuzzleRow>,
  source = 'lichess'
): StoredPuzzle | null {
  const moves = row.moves.split(' ').filter((move) => move.length > 0);
  const setup = moves[0];
  if (!setup || moves.length < 2) return null;

  const chess = new Chess();
  try {
    chess.load(row.fen);
    chess.move(uciToMove(setup));
  } catch {
    return null;
  }

  const solution = moves.slice(1);
  const first = solution[0];
  if (!first) return null;

  // Reject rows whose first solver move is not legal from the setup position.
  try {
    chess.move(uciToMove(first));
    chess.undo();
  } catch {
    return null;
  }

  return {
    id: row.id,
    fen: chess.fen(),
    moves: solution.join(' '),
    solver: chess.turn() === 'w' ? 'white' : 'black',
    rating: row.rating,
    themes: row.themes,
    openingTags: row.openingTags,
    gameUrl: row.gameUrl.length > 0 ? row.gameUrl : null,
    setupMove: setup,
    source
  };
}

function splitTags(value: string): string[] {
  return value.split(' ').filter((tag) => tag.length > 0);
}

/** The client-safe view of a stored puzzle; the solution is not included. */
export function puzzleView(puzzle: Readonly<StoredPuzzle>): PuzzleView {
  return {
    id: puzzle.id,
    fen: puzzle.fen,
    solverColor: puzzle.solver,
    rating: puzzle.rating,
    themes: splitTags(puzzle.themes),
    openingTags: splitTags(puzzle.openingTags),
    gameUrl: puzzle.gameUrl,
    lastMove: puzzleMove(puzzle.setupMove),
    source: puzzle.source
  };
}

/**
 * Check a solver move against the stored solution. The position is rebuilt from
 * `fen` so no client state is trusted. A wrong move leaves `step` unchanged; a
 * correct move plays the opponent's reply (when present) and advances.
 */
export function attemptPuzzle(
  puzzle: Readonly<StoredPuzzle>,
  move: string,
  step: number
): PuzzleAttemptOutcome {
  const moves = puzzle.moves.split(' ').filter((entry) => entry.length > 0);
  if (!Number.isInteger(step) || step < 0 || step * 2 >= moves.length) {
    throw new RangeError(`No solution move at step ${step}.`);
  }

  const chess = new Chess(puzzle.fen);
  for (let index = 0; index < step * 2; index += 1) {
    const prior = moves[index];
    if (!prior) throw new Error('The puzzle solution is truncated.');
    chess.move(uciToMove(prior));
  }

  const expected = moves[step * 2];
  if (!expected) throw new Error('The puzzle solution is truncated.');
  if (move.trim().toLowerCase() !== expected) {
    return {
      correct: false,
      solved: false,
      step,
      fen: chess.fen(),
      lastMove: null,
      // The wrong move settles the attempt; the client decides what to offer next.
      message: 'That is not the move.'
    };
  }

  chess.move(uciToMove(expected));
  let lastMove = expected;

  const opponent = moves[step * 2 + 1];
  if (opponent) {
    chess.move(uciToMove(opponent));
    lastMove = opponent;
  }

  const solved = step * 2 + 2 >= moves.length;
  return {
    correct: true,
    solved,
    step: step + 1,
    fen: chess.fen(),
    lastMove: puzzleMove(lastMove),
    message: solved ? 'Solved!' : null
  };
}
