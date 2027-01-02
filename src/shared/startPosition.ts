import { Chess } from 'chess.js';

import { UserError } from '../errors.js';
import { illegalPositionReason } from './moves.js';

/**
 * Normalise a FEN for a board position, rejecting unparseable and impossible
 * positions. Used wherever a player supplies a starting position: new games,
 * the analysis board, the HTTP API, and the MCP tools.
 */
export function normalizeStartFen(input: string): string {
  const fen = input.trim();
  if (fen.length === 0) {
    throw new UserError(
      'The starting FEN is empty. Enter a FEN, or leave it blank for the standard start.'
    );
  }

  let board: Chess;
  try {
    board = new Chess(fen);
  } catch {
    throw new UserError(`"${fen}" is not a valid FEN.`);
  }
  const normalized = board.fen();
  const illegal = illegalPositionReason(normalized);
  if (illegal) throw new UserError(`The starting position is illegal: ${illegal}.`);
  return normalized;
}

/** Why a position has no legal moves left, or null while play can continue. */
function finishedReason(board: Readonly<Chess>): string | null {
  if (board.isCheckmate()) return 'checkmate';
  if (board.isStalemate()) return 'stalemate';
  if (board.isDraw()) return 'a draw';
  return null;
}

/**
 * Normalise a FEN a new game will start from. Beyond the analysis rules, the
 * position must still be playable: a game created on an already decided
 * position would end before either seat could move.
 */
export function playableStartFen(input: string): string {
  const normalized = normalizeStartFen(input);
  const reason = finishedReason(new Chess(normalized));
  if (reason !== null) {
    throw new UserError(`The starting position is already over (${reason}).`);
  }
  return normalized;
}
