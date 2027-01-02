import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Pieces & Moves category. */
export const PIECE_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'king',
    term: 'King',
    category: 'Pieces & Moves',
    definition:
      'The piece that must be protected: it moves one square in any direction and may never move into check. It can also castle once per game.',
    seeAlso: ['castling', 'check', 'checkmate']
  },
  {
    id: 'queen',
    term: 'Queen',
    category: 'Pieces & Moves',
    definition:
      'The strongest piece. It moves any number of squares along a rank, file, or diagonal, but cannot jump over pieces.',
    seeAlso: ['rook', 'bishop', 'piece-value']
  },
  {
    id: 'rook',
    term: 'Rook',
    category: 'Pieces & Moves',
    definition:
      'A major piece that moves any number of squares along a rank or file. It also takes part in castling.',
    seeAlso: ['queen', 'castling', 'open-file', 'rook-on-seventh']
  },
  {
    id: 'bishop',
    term: 'Bishop',
    category: 'Pieces & Moves',
    definition:
      'A minor piece that moves any number of squares diagonally. Each bishop stays on the colour it starts on.',
    seeAlso: ['knight', 'good-bishop', 'bad-bishop', 'opposite-colored-bishops']
  },
  {
    id: 'knight',
    term: 'Knight',
    category: 'Pieces & Moves',
    definition:
      'A minor piece that moves in an L-shape: two squares along a rank or file and then one square perpendicular. It is the only piece that jumps over others.',
    seeAlso: ['bishop', 'outpost', 'fork']
  },
  {
    id: 'pawn',
    term: 'Pawn',
    category: 'Pieces & Moves',
    definition:
      'The weakest piece. Pawns move one square forward (two from their starting square), capture diagonally forward, and promote on reaching the far rank.',
    seeAlso: ['en-passant', 'promotion', 'pawn-structure', 'passed-pawn']
  },
  {
    id: 'minor-piece',
    term: 'Minor piece',
    category: 'Pieces & Moves',
    definition: 'A bishop or a knight, as opposed to a rook or queen (the major pieces).',
    seeAlso: ['major-piece', 'piece-value']
  },
  {
    id: 'major-piece',
    term: 'Major piece',
    category: 'Pieces & Moves',
    definition: 'A rook or a queen. Major pieces are worth more than bishops and knights.',
    seeAlso: ['minor-piece', 'piece-value']
  },
  {
    id: 'piece-value',
    term: 'Piece value',
    category: 'Pieces & Moves',
    definition:
      'A rough conventional scale for comparing material: pawn 1, knight and bishop about 3, rook 5, queen 9. The king has no value because it cannot be captured.',
    aliases: ['material value'],
    seeAlso: ['material', 'exchange']
  },
  {
    id: 'capture',
    term: 'Capture',
    category: 'Pieces & Moves',
    definition:
      'Taking an enemy piece by moving onto its square. In algebraic notation a capture is written with an x, as in Nxf6.',
    seeAlso: ['exchange', 'sacrifice']
  },
  {
    id: 'castling',
    term: 'Castling',
    category: 'Pieces & Moves',
    definition:
      'A one-time joint move of the king and a rook: the king moves two squares toward the rook and the rook jumps to the square beside it. It requires both pieces unmoved, empty squares between them, and the king not in check or crossing an attacked square.',
    aliases: ['castle', 'kingside castling', 'queenside castling'],
    seeAlso: ['king', 'rook', 'king-safety']
  },
  {
    id: 'en-passant',
    term: 'En passant',
    category: 'Pieces & Moves',
    definition:
      'A pawn capture of an enemy pawn that has just advanced two squares, taking it on the square it passed over. It is legal only on the immediately following move.',
    aliases: ['en passant', 'ep'],
    seeAlso: ['pawn']
  },
  {
    id: 'promotion',
    term: 'Promotion',
    category: 'Pieces & Moves',
    definition:
      'A pawn that reaches the far rank must become a queen, rook, bishop, or knight of its own colour. The new piece takes over on the same move.',
    seeAlso: ['underpromotion', 'pawn', 'endgame']
  },
  {
    id: 'underpromotion',
    term: 'Underpromotion',
    category: 'Pieces & Moves',
    definition:
      'Promoting a pawn to a rook, bishop, or knight rather than a queen — useful to avoid stalemate or to give an immediate check or fork.',
    seeAlso: ['promotion']
  }
];
