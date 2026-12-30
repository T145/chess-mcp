import { Chess, type Move } from 'chess.js';

import { flipTurn, seeExchange } from './exchange.js';
import { MATERIAL_VALUES } from './material.js';

/**
 * Static tactical tests: what a move attacks, and what it threatens.
 *
 * These read the position rather than the engine's reply line, so they are cheap
 * enough to run for candidate moves. The review classifier uses them for the
 * "tricky" label and the review board uses them for the fork arrows it draws, so
 * a fork means the same thing in both places.
 */

/** The two squares a coordinate move touches. */
export interface MoveSquares {
  readonly from: string;
  readonly to: string;
}

const SQUARE_NAME = /^[a-h][1-8]$/u;

export function parseSquares(uci: string): MoveSquares | null {
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  if (!SQUARE_NAME.test(from) || !SQUARE_NAME.test(to)) return null;
  return { from, to };
}

/** The position with `turn` to move; flipping drops the stale en passant square. */
export function positionFor(fen: string, turn: 'w' | 'b'): Chess {
  const active = fen.split(' ')[1];
  return new Chess(active === turn ? fen : flipTurn(fen));
}

/**
 * Legal captures in `position`, optionally narrowed to one origin or destination
 * square. A king is never captured: the turn-flipped boards these helpers read
 * would otherwise offer the king as a capture target.
 */
function captureMoves(
  position: Readonly<Chess>,
  filter: Readonly<{ from?: string; to?: string }> = {}
): Move[] {
  return position.moves({ verbose: true }).filter((move) => {
    if (move.captured === undefined || move.captured === 'k') return false;
    if (filter.from !== undefined && move.from !== filter.from) return false;
    if (filter.to !== undefined && move.to !== filter.to) return false;
    return true;
  });
}

/** Point value of a piece as named by chess.js; anything else is worth nothing. */
export function pieceValue(piece: string | undefined): number {
  if (piece === 'q' || piece === 'r' || piece === 'b' || piece === 'n' || piece === 'p') {
    return MATERIAL_VALUES[piece];
  }
  return 0;
}

/** True when the side to move can win material by capturing on `square`. */
function winsCaptureOn(position: Readonly<Chess>, square: string): boolean {
  for (const move of captureMoves(position, { to: square })) {
    const victim = pieceValue(move.captured);
    const probe = new Chess(position.fen());
    probe.move({ from: move.from, to: move.to, promotion: move.promotion });
    if (victim - seeExchange(probe, move.to) > 0) return true;
  }
  return false;
}

function centerDistance(square: string): number {
  const file = (square.codePointAt(0) ?? 97) - 97;
  const rank = Number(square[1]) - 1;
  return Math.abs(file - 3.5) + Math.abs(rank - 3.5);
}

/**
 * The pieces the played move forks: captures the moved piece has from its new
 * square that it did not have from its old one, most central first.
 *
 * A fork the opponent can simply capture is not a fork, so the moved piece must
 * survive on its destination square.
 */
export function forkedSquares(beforeFen: string, afterFen: string, playedUci: string): string[] {
  const played = parseSquares(playedUci);
  if (!played) return [];
  if (winsCaptureOn(new Chess(afterFen), played.to)) return [];

  const before = new Chess(beforeFen);
  const mover = before.turn();
  const moverAfter = positionFor(afterFen, mover);
  const attackedBefore = new Set(
    captureMoves(before, { from: played.from }).map((move) => move.to)
  );
  return [
    ...new Set(
      captureMoves(moverAfter, { from: played.to })
        .map((move) => move.to)
        .filter((to) => !attackedBefore.has(to))
    )
  ].toSorted((a, b) => centerDistance(a) - centerDistance(b) || a.localeCompare(b));
}

/**
 * True when the side that just moved threatens mate: given a free move, they
 * have a checkmate. `fen` is the position after that move, so the opponent is to
 * move — a position where they are already in check, or the game is over, is
 * left alone, because they have to answer the check rather than a mate threat.
 */
export function threatensMate(fen: string): boolean {
  const board = new Chess(fen);
  if (board.isGameOver() || board.inCheck()) return false;

  const probe = new Chess(flipTurn(fen));
  for (const move of probe.moves({ verbose: true })) {
    probe.move(move);
    const mate = probe.isCheckmate();
    probe.undo();
    if (mate) return true;
  }
  return false;
}
