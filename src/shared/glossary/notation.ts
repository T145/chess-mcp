import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Notation category. */
export const NOTATION_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'algebraic-notation',
    term: 'Algebraic notation',
    category: 'Notation',
    definition:
      'The standard way of writing moves using piece letters and squares, such as Nf3 or exd5. Moves are numbered in pairs, e.g. 1. e4 e5 2. Nf3.',
    seeAlso: ['san', 'lan', 'uci']
  },
  {
    id: 'san',
    term: 'SAN',
    category: 'Notation',
    definition:
      'Standard Algebraic Notation, the usual record of a move: piece letter (omitted for pawns), capture x, destination square, promotion, and check symbols — e.g. Qxh7+ or e8=Q.',
    aliases: ['standard algebraic notation'],
    seeAlso: ['algebraic-notation', 'lan', 'uci']
  },
  {
    id: 'lan',
    term: 'LAN',
    category: 'Notation',
    definition:
      'Long Algebraic Notation, which names both the from and to squares, such as Ng1-f3 or e2-e4. It is unambiguous and easy for computers to parse.',
    aliases: ['long algebraic notation'],
    seeAlso: ['san', 'uci']
  },
  {
    id: 'uci',
    term: 'UCI',
    category: 'Notation',
    definition:
      'Universal Chess Interface: the protocol engines speak, and also the plain move format it uses — from square, to square, and a promotion letter, e.g. e2e4 or e7e8q.',
    aliases: ['universal chess interface'],
    seeAlso: ['lan', 'san']
  },
  {
    id: 'fen',
    term: 'FEN',
    category: 'Notation',
    definition:
      'Forsyth–Edwards Notation: a single text string describing a position — piece placement, side to move, castling rights, en passant square, and move counters.',
    aliases: ['forsyth-edwards notation'],
    seeAlso: ['pgn', 'uci']
  },
  {
    id: 'pgn',
    term: 'PGN',
    category: 'Notation',
    definition:
      'Portable Game Notation: a text format for a whole game, with tag pairs (players, result, date) followed by the moves in algebraic notation and optional comments.',
    aliases: ['portable game notation'],
    seeAlso: ['fen', 'san']
  },
  {
    id: 'figurine-notation',
    term: 'Figurine notation',
    category: 'Notation',
    definition:
      'Algebraic notation that draws a small piece icon instead of the letters K, Q, R, B, or N.',
    aliases: ['figurine'],
    seeAlso: ['san']
  },
  {
    id: 'annotation-symbol',
    term: 'Annotation symbol',
    category: 'Notation',
    definition:
      'A mark in published games that grades a move: ! for a good move, ? for a mistake, !! for brilliant, ?? for a blunder, and !? or ?! for interesting or dubious moves.',
    aliases: ['annotation symbols', 'nag'],
    seeAlso: ['result-notation', 'san']
  },
  {
    id: 'result-notation',
    term: 'Result notation',
    category: 'Notation',
    definition:
      'How the outcome is written at the end of a game: 1-0 (White wins), 0-1 (Black wins), 1/2-1/2 (draw), or * when the game is unfinished.',
    seeAlso: ['pgn', 'draw']
  }
];
