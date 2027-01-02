import { Chess } from 'chess.js';

import { UserError } from '../errors.js';
import { illegalPositionReason } from './moves.js';

const FILES = 'abcdefgh';

interface PlacedPiece {
  readonly color: 'w' | 'b';
  readonly type: string;
}

/**
 * The pieces placed by a FEN placement field. Read from the placement text
 * rather than chess.js: chess.js fabricates the captured pawn on an en passant
 * square even when the placement has no pawn there.
 */
function placedPieces(placement: string): Map<string, PlacedPiece> {
  const pieces = new Map<string, PlacedPiece>();
  const rows = placement.split('/');
  rows.forEach((row, index) => {
    const rank = 8 - index;
    let file = 0;
    for (const char of row) {
      if (char >= '1' && char <= '8') {
        file += Number(char);
        continue;
      }
      const lower = char.toLowerCase();
      const square = `${FILES[file] ?? ''}${rank}`;
      pieces.set(square, { color: char === lower ? 'b' : 'w', type: lower });
      file += 1;
    }
  });
  return pieces;
}

function hasPiece(
  pieces: ReadonlyMap<string, Readonly<PlacedPiece>>,
  square: string,
  color: 'w' | 'b',
  type: 'k' | 'r' | 'p'
): boolean {
  const piece = pieces.get(square);
  return piece?.color === color && piece.type === type;
}

/**
 * Drop castling rights the board cannot support: chess.js keeps whatever the
 * castling field says, so a hand-edited FEN can offer O-O with no rook or king
 * on its home squares. Returns '-' when nothing is left.
 */
function validCastling(pieces: ReadonlyMap<string, Readonly<PlacedPiece>>, field: string): string {
  let rights = '';
  if (field.includes('K') && hasPiece(pieces, 'e1', 'w', 'k') && hasPiece(pieces, 'h1', 'w', 'r')) {
    rights += 'K';
  }
  if (field.includes('Q') && hasPiece(pieces, 'e1', 'w', 'k') && hasPiece(pieces, 'a1', 'w', 'r')) {
    rights += 'Q';
  }
  if (field.includes('k') && hasPiece(pieces, 'e8', 'b', 'k') && hasPiece(pieces, 'h8', 'b', 'r')) {
    rights += 'k';
  }
  if (field.includes('q') && hasPiece(pieces, 'e8', 'b', 'k') && hasPiece(pieces, 'a8', 'b', 'r')) {
    rights += 'q';
  }
  return rights.length > 0 ? rights : '-';
}

/**
 * Keep an en passant target only when it records a real double push: the
 * opponent's pawn sits beside it, the square behind that pawn was vacated, and
 * the target square itself is empty. Otherwise clear it to '-'.
 */
function validEnPassant(
  pieces: ReadonlyMap<string, Readonly<PlacedPiece>>,
  turn: string,
  field: string
): string {
  if (!/^[a-h][36]$/u.test(field) || pieces.has(field)) return '-';
  const file = field[0];
  // White to move on rank 6: Black just played ...e7-e5 (pawn on e5, e7 empty).
  if (
    turn === 'w' &&
    field[1] === '6' &&
    hasPiece(pieces, `${file}5`, 'b', 'p') &&
    !pieces.has(`${file}7`)
  ) {
    return field;
  }
  // Black to move on rank 3: White just played e2-e4 (pawn on e4, e2 empty).
  if (
    turn === 'b' &&
    field[1] === '3' &&
    hasPiece(pieces, `${file}4`, 'w', 'p') &&
    !pieces.has(`${file}2`)
  ) {
    return field;
  }
  return '-';
}

/**
 * Rebuild a FEN with castling and en passant rights the position can honour.
 * The rights come from the caller's FEN because chess.js's own `fen()` drops an
 * en passant square that no pawn can capture, which would erase a legitimate
 * double push before the validator could keep it.
 */
function withSupportedRights(input: string, normalizedFen: string): string {
  const [placement = '', turn = 'w', , , half = '0', full = '1'] = normalizedFen.split(' ');
  const rawFields = input.split(/\s+/u);
  const castling = rawFields[2] ?? '-';
  const enPassant = rawFields[3] ?? '-';
  const pieces = placedPieces(placement);
  return [
    placement,
    turn,
    validCastling(pieces, castling),
    validEnPassant(pieces, turn, enPassant),
    half,
    full
  ].join(' ');
}

/**
 * Normalise a FEN for a board position, rejecting unparseable and impossible
 * positions and clearing castling or en passant rights the board cannot
 * support. Used wherever a player supplies a starting position: new games,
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
  const normalized = withSupportedRights(fen, board.fen());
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
