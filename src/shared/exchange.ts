import { Chess } from 'chess.js';
import type { PieceSymbol, Square } from 'chess.js';

import { MATERIAL_VALUES } from './material.js';
import type { Color } from './protocol.js';

/**
 * Static exchange evaluation (SEE) and the "material on offer" summary built on
 * top of it.
 *
 * Chess engines use SEE to answer "is this piece hanging?" without searching:
 * the captures on a square are played out with the least valuable attacker
 * first, and both sides may stop at any point, so the result is the net material
 * the capturing side can force. That is the same test the most-Brilliant-move
 * project (https://github.com/WintrCat/wintrchess-lib, behind
 * https://www.youtube.com/watch?v=IGqTGLFjFnk) uses to find sacrifices, and it
 * is what "Ingenious" counts: how much material a move leaves on offer, and how
 * many different ways the opponent can take it.
 */

/** The king is never captured; the value only keeps the attacker ordering sane. */
const KING_EXCHANGE_VALUE = 1_000;

/** Captures run out long before this, so the guard only stops pathological recursion. */
const SEE_MAX_DEPTH = 16;

function exchangeValue(piece: PieceSymbol): number {
  return piece === 'k' ? KING_EXCHANGE_VALUE : MATERIAL_VALUES[piece];
}

/**
 * The same position with the other side to move. The en passant square is
 * dropped because it belongs to the side that just moved, so it is no longer a
 * legal target once the turn flips.
 */
export function flipTurn(fen: string): string {
  const fields = fen.split(' ');
  const turn = fields[1] === 'b' ? 'w' : 'b';
  return [fields[0] ?? '', turn, fields[2] ?? '-', '-', fields[4] ?? '0', fields[5] ?? '1'].join(
    ' '
  );
}

/**
 * Material the side to move wins by capturing on `square`, assuming a full
 * exchange and that either side may stop whenever trading stops paying.
 *
 * `position` is mutated while searching and restored before returning. En
 * passant captures are not part of the exchange: the victim is not on the
 * destination square, and a pawn taken in passing is never the piece a
 * sacrifice is built around.
 */
export function seeExchange(position: Readonly<Chess>, square: Square, depth = 0): number {
  const victim = position.get(square);
  if (!victim || depth > SEE_MAX_DEPTH) return 0;

  const captures = position
    .moves({ verbose: true })
    .filter((move) => move.to === square && move.captured !== undefined)
    .toSorted((a, b) => exchangeValue(a.piece) - exchangeValue(b.piece));
  if (captures.length === 0) return 0;

  const value = exchangeValue(victim.type);
  let best = 0;
  for (const capture of captures) {
    position.move({ from: capture.from, to: capture.to, promotion: capture.promotion });
    const gain = value - seeExchange(position, square, depth + 1);
    position.undo();
    if (gain > best) best = gain;
  }

  return best;
}

/** One of the mover's pieces that the opponent can win material by taking. */
export interface OfferedPiece {
  readonly square: Square;
  readonly piece: PieceSymbol;
  /** Material the opponent wins by starting the exchange here, in pawns. */
  readonly value: number;
  /** Capturing moves the opponent has onto this square. */
  readonly ways: number;
}

/** What one side is leaving on the board for the opponent to take. */
export interface MaterialOffer {
  readonly pieces: readonly OfferedPiece[];
  /** Total material on offer, in pawns (the sum of the pieces' exchange values). */
  readonly material: number;
  /** Distinct capturing moves the opponent has onto the pieces on offer. */
  readonly ways: number;
}

const EMPTY_OFFER: MaterialOffer = { pieces: [], material: 0, ways: 0 };

/**
 * Summarise the material `color` is offering: every piece of theirs the opponent
 * can profitably capture, the total value at stake, and how many distinct
 * captures are available. A move that offers a piece in one way is a normal
 * sacrifice; a move that offers material in several ways is what the video calls
 * "hanging the whole board".
 *
 * `minimumLoss` is the material a capture has to win to count. The sacrifice
 * thresholds use an exchange (2 pawns) so a merely loose pawn never registers.
 */
export function materialOffer(fen: string, color: Color, minimumLoss = 2): MaterialOffer {
  const position = new Chess(fen);
  const opponentIsToMove = (position.turn() === 'w' ? 'white' : 'black') !== color;
  const board = opponentIsToMove ? position : new Chess(flipTurn(fen));
  const side = color === 'white' ? 'w' : 'b';

  const captures = board.moves({ verbose: true }).filter((move) => move.captured !== undefined);
  if (captures.length === 0) return EMPTY_OFFER;

  const pieces: OfferedPiece[] = [];
  for (const row of board.board()) {
    for (const entry of row) {
      if (!entry || entry.color !== side || entry.type === 'k') continue;

      const value = seeExchange(board, entry.square);
      if (value < minimumLoss) continue;

      const ways = captures.filter((move) => move.to === entry.square).length;
      pieces.push({ square: entry.square, piece: entry.type, value, ways });
    }
  }

  return {
    pieces,
    material: pieces.reduce((total, piece) => total + piece.value, 0),
    ways: pieces.reduce((total, piece) => total + piece.ways, 0)
  };
}
