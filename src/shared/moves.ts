import { Chess } from 'chess.js';

import { UserError } from '../errors.js';
import type { CourseMoveInput } from './course.js';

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
