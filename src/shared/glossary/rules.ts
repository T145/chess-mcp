import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Rules category. */
export const RULE_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'board',
    term: 'Board',
    category: 'Rules',
    definition:
      'The 8×8 grid of 64 squares the game is played on. Squares alternate light and dark, and a1 is a dark square.',
    aliases: ['chessboard']
  },
  {
    id: 'file',
    term: 'File',
    category: 'Rules',
    definition:
      "A vertical column of eight squares, labelled a through h from White's left to right.",
    seeAlso: ['rank']
  },
  {
    id: 'rank',
    term: 'Rank',
    category: 'Rules',
    definition:
      "A horizontal row of eight squares, numbered 1 through 8 starting from White's side.",
    seeAlso: ['file']
  },
  {
    id: 'check',
    term: 'Check',
    category: 'Rules',
    definition:
      'A king is in check when an enemy piece attacks its square. The player in check must answer it at once: move the king, capture the attacker, or block the attack.',
    seeAlso: ['checkmate', 'discovered-check', 'double-check']
  },
  {
    id: 'checkmate',
    term: 'Checkmate',
    category: 'Rules',
    definition:
      'A king is in check and has no legal move that removes the attack. The checkmating player wins the game immediately.',
    aliases: ['mate'],
    seeAlso: ['check', 'stalemate', 'smothered-mate', 'back-rank-mate']
  },
  {
    id: 'stalemate',
    term: 'Stalemate',
    category: 'Rules',
    definition: 'The player to move has no legal move but is not in check. The game is a draw.',
    seeAlso: ['draw', 'checkmate']
  },
  {
    id: 'legal-move',
    term: 'Legal move',
    category: 'Rules',
    definition:
      "A move that follows the rules for the piece and leaves the mover's own king out of check. A player may not make any other kind of move.",
    seeAlso: ['check', 'checkmate']
  },
  {
    id: 'threefold-repetition',
    term: 'Threefold repetition',
    category: 'Rules',
    definition:
      'A draw claim available when the same position — same side to move, castling rights, and en passant rights — occurs three times.',
    aliases: ['repetition'],
    seeAlso: ['draw', 'fifty-move-rule']
  },
  {
    id: 'fifty-move-rule',
    term: 'Fifty-move rule',
    category: 'Rules',
    definition:
      'A draw claim available once each player has made 50 moves with no pawn move and no capture.',
    aliases: ['50-move rule'],
    seeAlso: ['draw', 'threefold-repetition']
  },
  {
    id: 'insufficient-material',
    term: 'Insufficient material',
    category: 'Rules',
    definition:
      'A drawn position because neither side can possibly checkmate with the material left — for example king against king, or king and bishop against king.',
    seeAlso: ['draw', 'stalemate']
  },
  {
    id: 'draw',
    term: 'Draw',
    category: 'Rules',
    definition:
      'A game with no winner. Draws arise by stalemate, agreement, threefold repetition, the fifty-move rule, insufficient material, or a dead position.',
    seeAlso: ['stalemate', 'threefold-repetition', 'fifty-move-rule', 'insufficient-material']
  },
  {
    id: 'resignation',
    term: 'Resignation',
    category: 'Rules',
    definition: 'The player to move concedes the game, and the opponent wins immediately.',
    aliases: ['resign'],
    seeAlso: ['draw', 'timeout']
  },
  {
    id: 'timeout',
    term: 'Timeout',
    category: 'Rules',
    definition:
      "A player's clock reaches zero and they lose on time, unless the opponent cannot checkmate by any possible series of legal moves, in which case the game is a draw.",
    aliases: ['flag fall', 'flag'],
    seeAlso: ['clock', 'time-control', 'resignation']
  }
];
