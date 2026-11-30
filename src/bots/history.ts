/**
 * The last few board positions before the current one.
 *
 * Maia conditions on up to eight prior positions; `maia3-js` pads the current
 * board when no history is given, which is what the Python engine does with
 * `use_uci_history=False`. Passing the real history is closer to how the model
 * was trained, so the driver and the CLI hand it the game's own move list.
 */
import { Chess } from 'chess.js';

/** FENs of the positions before `moves`'s last move, oldest first. */
export function boardHistory(
  initialFen: string,
  moves: readonly string[],
  limit = 8
): string[] {
  if (moves.length === 0 || limit <= 0) return [];

  let chess: Chess;
  try {
    chess = new Chess(initialFen);
  } catch {
    return [];
  }

  const fens: string[] = [];
  for (const san of moves) {
    try {
      chess.move(san);
    } catch {
      break;
    }
    fens.push(chess.fen());
  }

  // `fens` ends with the current position; the model wants the ones before it.
  const end = Math.max(0, fens.length - 1);
  return fens.slice(Math.max(0, end - limit), end);
}
