import { Chess } from 'chess.js';

import { UserError } from '../errors.js';
import type { CourseMoveInput } from './course.js';
import { pieceCounts } from './material.js';

/** A single board square, e.g. `e4`. */
const SQUARE = /^[a-h][1-8]$/u;
/** Coordinate (UCI) input such as `e2e4` or `e7e8q` — never accepted as authored SAN. */
const UCI = /^[a-h][1-8][a-h][1-8][qrbnQRBN]?$/u;
/** Long algebraic with a piece letter, e.g. `Ng1f3` or `Rc1xc8`. */
const LONG_ALGEBRAIC = /^[KQRBN][a-h][1-8]x?[a-h][1-8]/u;
/** UCI with an optional separator, as the learner API also accepts (`e2-e4`). */
const UCI_LEARNER = /^([a-h][1-8])[\s-]?([a-h][1-8])([qrbnQRBN])?$/u;
/** PGN annotation marks that may follow a move: `Nf3!`, `e4?!`. */
const ANNOTATION = /[!?]+$/u;

function stripAnnotations(input: string): string {
  return input.replace(ANNOTATION, '');
}

/** Build a board from a FEN, reporting a bad FEN as a user error. */
function boardFromFen(fen: string): Chess {
  try {
    return new Chess(fen);
  } catch {
    throw new UserError(`"${fen}" is not a valid FEN.`);
  }
}

/** A parsed move: its canonical SAN plus the FEN it leads to. */
export interface ParsedMove {
  readonly san: string;
  readonly fen: string;
}

/**
 * Parse one authored move as algebraic notation and return its canonical SAN.
 *
 * This is the strict path used for everything the author writes: lesson moves,
 * variations, `expected` moves, quiz `accepted` moves and `feedbackByMove` keys.
 * Coordinate input is rejected with a pointer to SAN; annotation marks are
 * dropped; castling may be written `0-0-0`; chess.js supplies the check/mate
 * suffix (`Qb3+`, `Rxc1#`) so stored move text is always canonical SAN.
 */
export function parseAlgebraic(fen: string, input: string, label: string): ParsedMove {
  const text = input.trim();
  if (!text) throw new UserError(`${label} is empty.`);

  const san = stripAnnotations(text).replaceAll('0', 'O');
  if (UCI.test(san) || LONG_ALGEBRAIC.test(san)) {
    throw new UserError(
      `${label} ("${text}") must be algebraic notation (SAN), such as "e4", "Nf3" or "Rxc1#", ` +
        'not long algebraic (Ng1f3) or coordinate (e2e4) notation.'
    );
  }

  const chess = boardFromFen(fen);
  try {
    const move = chess.move(san);
    return { san: move.san, fen: chess.fen() };
  } catch {
    throw new UserError(
      `${label} ("${text}") is not legal algebraic notation in that position.`
    );
  }
}

/**
 * Stockfish treats an impossible position as fatal: it prints
 * `CRITICAL ERROR … Reason: Invalid FEN. More than 32 pieces on the board.`
 * (or `Unsupported position. King can be captured`) and exits with code 1, which
 * takes the shared UCI session down with it. So a position is checked before it
 * reaches the engine. chess.js rejects a missing or duplicated king when it
 * builds a board, but it happily accepts three knights or nine pawns, so those
 * cases are checked here.
 */

/** A legal army is 16 men and 8 pawns; promotions convert pawns, never add men. */
const MAX_MEN_PER_SIDE = 16;
const MAX_PAWNS_PER_SIDE = 8;

/**
 * Explain why a FEN cannot be a position from a legal game, or return null when
 * it could be. Total function: a FEN it cannot even parse is reported, not thrown.
 */
export function illegalPositionReason(fen: string): string | null {
  let whiteKings = 0;
  let blackKings = 0;
  for (const char of fen.split(' ')[0] ?? '') {
    if (char === 'K') whiteKings += 1;
    else if (char === 'k') blackKings += 1;
  }
  if (whiteKings !== 1 || blackKings !== 1) {
    return `it has ${whiteKings} white and ${blackKings} black kings`;
  }

  for (const colour of ['white', 'black'] as const) {
    const counts = pieceCounts(fen, colour);
    if (counts.p > MAX_PAWNS_PER_SIDE) {
      return `${colour} has ${counts.p} pawns (a legal game starts with ${MAX_PAWNS_PER_SIDE})`;
    }
    const men = counts.p + counts.n + counts.b + counts.r + counts.q + 1;
    if (men > MAX_MEN_PER_SIDE) {
      return `${colour} has ${men} men on the board (a legal game allows ${MAX_MEN_PER_SIDE})`;
    }
  }

  let board: Chess;
  try {
    board = new Chess(fen);
  } catch {
    return 'it is not a valid FEN';
  }

  // The side that is not to move must not be capturable: that position would
  // already have lost its king — Stockfish's "King can be captured".
  const mover = board.turn();
  const defender = mover === 'w' ? 'b' : 'w';
  for (const row of board.board()) {
    for (const piece of row) {
      if (!piece || piece.type !== 'k' || piece.color !== defender) continue;
      if (board.attackers(piece.square, mover).length > 0) {
        return (
          `the ${defender === 'w' ? 'white' : 'black'} king on ${piece.square} can be captured`
        );
      }
    }
  }

  return null;
}

/**
 * Parse a learner answer — SAN, coordinate, or a from/to object — into canonical
 * SAN. Learners may use either notation; what is stored and graded is SAN.
 */
export function parseMoveInput(
  fen: string,
  input: Readonly<CourseMoveInput>,
  label = 'Move'
): ParsedMove {
  const chess = boardFromFen(fen);
  try {
    if (typeof input === 'object') {
      const { from, to } = input;
      if (!SQUARE.test(from) || !SQUARE.test(to)) {
        throw new UserError('A move object needs valid "from" and "to" squares.');
      }
      const move = chess.move({
        from,
        to,
        ...(input.promotion === undefined ? {} : { promotion: input.promotion })
      });
      return { san: move.san, fen: chess.fen() };
    }

    const text = input.trim();
    if (!text) throw new UserError('Move is empty.');

    const coordinate = UCI_LEARNER.exec(text);
    if (coordinate) {
      const [, from, to, promotion] = coordinate;
      if (!from || !to || !SQUARE.test(from) || !SQUARE.test(to)) {
        throw new UserError('UCI move needs valid "from" and "to" squares.');
      }
      const piece = promotion?.toLowerCase();
      const move = chess.move({
        from,
        to,
        ...(piece === 'q' || piece === 'r' || piece === 'b' || piece === 'n'
          ? { promotion: piece }
          : {})
      });
      return { san: move.san, fen: chess.fen() };
    }

    const move = chess.move(stripAnnotations(text).replaceAll('0', 'O'));
    return { san: move.san, fen: chess.fen() };
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(
      `${label} "${typeof input === 'string' ? input : JSON.stringify(input)}" is not legal here.`
    );
  }
}
