import { Chess } from 'chess.js';

import type { Color } from '../shared/protocol.js';
import type { PuzzleAttemptResult, PuzzleHint, PuzzleMove, PuzzleView } from '../shared/puzzles.js';

/** The outcome of a move check, before the caller attaches rating and counters. */
export type PuzzleAttemptOutcome = Omit<PuzzleAttemptResult, 'rating' | 'stats' | 'hinted'>;

/** Hints stop naming the destination after this level; asking again repeats it. */
export const HINT_MAX_LEVEL = 2;

const PIECE_NAMES: Readonly<Record<string, string>> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king'
};

/** Common Lichess themes in plain words; unknown themes are humanized instead. */
const THEME_CUES: Readonly<Record<string, string>> = {
  mateIn1: 'Look for a checkmate in one.',
  mateIn2: 'Look for a checkmate in two.',
  mateIn3: 'Look for a checkmate in three.',
  fork: 'Look for a fork.',
  pin: 'Look for a pin.',
  skewer: 'Look for a skewer.',
  discoveredAttack: 'Look for a discovered attack.',
  doubleCheck: 'Look for a double check.',
  sacrifice: 'Look for a sacrifice.',
  backRankMate: 'Look for a back-rank mate.',
  smotheredMate: 'Look for a smothered mate.',
  promotion: 'Look for a promotion.'
};

/** A plain-language cue for a known theme; '' for themes without one. */
function themeCue(theme: string): string {
  return Object.hasOwn(THEME_CUES, theme) ? (THEME_CUES[theme] ?? '') : '';
}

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
function uciToMove(uci: string): UciMove {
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
function puzzleMove(uci: string | null): PuzzleMove | null {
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
  /** The source's rating; 0 marks a puzzle with no rating (Chess.com). */
  readonly rating: number;
  readonly themes: string;
  readonly openingTags: string;
  readonly gameUrl: string | null;
  readonly setupMove: string | null;
  readonly source: string;
  /** Chess.com's puzzle title; null for sources that publish none. */
  readonly title: string | null;
  /** Epoch ms the source published the puzzle; null when unknown. */
  readonly publishedAt: number | null;
  /** Image URL published with the puzzle; null when unknown. */
  readonly imageUrl: string | null;
  /** The source's page for the puzzle; null when unknown. */
  readonly sourceUrl: string | null;
  /** Lichess popularity score; 0 when the source publishes none. */
  readonly popularity: number;
  /** Times the puzzle was played on the source; 0 when unknown. */
  readonly plays: number;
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
    source,
    title: null,
    publishedAt: null,
    imageUrl: null,
    sourceUrl: null,
    popularity: row.popularity,
    plays: row.plays
  };
}

function splitTags(value: string): string[] {
  return value.split(' ').filter((tag) => tag.length > 0);
}

/** Solver moves in a stored solution: every other entry, starting with the solver. */
export function solverMoveCount(moves: string): number {
  const count = moves.split(' ').filter((entry) => entry.length > 0).length;
  return Math.ceil(count / 2);
}

/** The client-safe view of a stored puzzle; the solution is not included. */
export function puzzleView(puzzle: Readonly<StoredPuzzle>): PuzzleView {
  return {
    id: puzzle.id,
    fen: puzzle.fen,
    solverColor: puzzle.solver,
    rating: puzzle.rating > 0 ? puzzle.rating : null,
    themes: splitTags(puzzle.themes),
    openingTags: splitTags(puzzle.openingTags),
    gameUrl: puzzle.gameUrl,
    lastMove: puzzleMove(puzzle.setupMove),
    source: puzzle.source,
    popularity: puzzle.popularity,
    plays: puzzle.plays,
    moveCount: solverMoveCount(puzzle.moves),
    title: puzzle.title,
    publishedAt: puzzle.publishedAt,
    imageUrl: puzzle.imageUrl,
    sourceUrl: puzzle.sourceUrl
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

/**
 * A progressive hint for the solver move at `step`. Level 1 names the piece to
 * move and hints at the puzzle's theme; level 2 also names the destination
 * square. The position is rebuilt from `fen` and the verified solution prefix,
 * so the hint can only ever describe the move the solver is actually at.
 */
export function hintFor(puzzle: Readonly<StoredPuzzle>, step: number, level: number): PuzzleHint {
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

  const move = uciToMove(expected);
  const piece =
    chess
      .board()
      .flat()
      .find((entry) => entry?.square === move.from) ?? null;
  const pieceName = piece ? (PIECE_NAMES[piece.type] ?? 'piece') : 'piece';
  const themes = splitTags(puzzle.themes);
  const theme = themes[0];
  // Lichess lists themes alphabetically, so the first one is often "advantage"
  // or "endgame"; cue from the first theme that has a written cue instead.
  const cued = themes.find((tag) => themeCue(tag).length > 0);
  const cue = cued ? themeCue(cued) : '';
  const clamped = Number.isFinite(level)
    ? Math.min(HINT_MAX_LEVEL, Math.max(1, Math.trunc(level)))
    : 1;

  if (clamped >= 2) {
    return {
      step,
      level: HINT_MAX_LEVEL,
      text: `Move the ${pieceName} from ${move.from} to ${move.to}.`,
      from: move.from,
      to: move.to,
      ...(theme ? { theme } : {})
    };
  }
  return {
    step,
    level: 1,
    text: `Move the ${pieceName} on ${move.from}.${cue ? ` ${cue}` : ''}`,
    from: move.from,
    ...(theme ? { theme } : {})
  };
}
