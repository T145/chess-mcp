import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Endgames category. */
export const ENDGAME_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'endgame',
    term: 'Endgame',
    category: 'Endgames',
    definition:
      'The final phase of a game, once most pieces are gone and the focus shifts to pawn promotion and precise king play.',
    aliases: ['endgames'],
    seeAlso: ['promotion', 'opposition', 'tablebase']
  },
  {
    id: 'opposition',
    term: 'Opposition',
    category: 'Endgames',
    definition:
      'King endgame geometry: with two kings facing each other across one square, the side who does not have to move has the opposition and can force the other king back.',
    seeAlso: ['endgame', 'zugzwang', 'key-squares']
  },
  {
    id: 'key-squares',
    term: 'Key squares',
    category: 'Endgames',
    definition:
      'The squares for a pawn on the 5th–7th rank that guarantee promotion if its own king reaches one of them before the enemy king.',
    seeAlso: ['endgame', 'opposition', 'promotion']
  },
  {
    id: 'lucena-position',
    term: 'Lucena position',
    category: 'Endgames',
    definition:
      "The classic winning rook endgame: the stronger side's king is in front of a seventh-rank pawn and the defender's rook checks from behind or the side. The 'bridge' technique forces promotion.",
    seeAlso: ['philidor-position', 'rook-endgame']
  },
  {
    id: 'philidor-position',
    term: 'Philidor position',
    category: 'Endgames',
    definition:
      "The classic drawing rook endgame: the defender's rook stays on the third rank while the attacker's pawn is on the fifth, then checks from behind once the pawn advances.",
    seeAlso: ['lucena-position', 'rook-endgame']
  },
  {
    id: 'square-of-the-pawn',
    term: 'Square of the pawn',
    category: 'Endgames',
    definition:
      "A counting rule for pawn races: draw the square whose side is the pawn's distance from promotion. If the defending king can step into that square, it catches the pawn.",
    aliases: ['rule of the square'],
    seeAlso: ['passed-pawn', 'endgame']
  },
  {
    id: 'outside-passed-pawn',
    term: 'Outside passed pawn',
    category: 'Endgames',
    definition:
      'A passed pawn on a wing away from the main body of pawns. It is valuable because it drags the enemy king away and creates a decisive diversion.',
    seeAlso: ['passed-pawn', 'endgame']
  },
  {
    id: 'fortress',
    term: 'Fortress',
    category: 'Endgames',
    definition:
      'A defensive setup that holds a draw despite being behind in material, because the opponent cannot make progress without conceding the draw.',
    seeAlso: ['endgame', 'draw']
  },
  {
    id: 'bishop-and-knight-mate',
    term: 'Bishop and knight mate',
    category: 'Endgames',
    definition:
      "The forced checkmate with king, bishop, and knight against a lone king. The attacker must drive the king to a corner of the bishop's colour.",
    seeAlso: ['endgame', 'checkmate', 'tablebase']
  },
  {
    id: 'rook-endgame',
    term: 'Rook endgame',
    category: 'Endgames',
    definition:
      'An endgame with rooks on the board, often a rook and pawns each. They are the most common endgames and are famous for being drawish and technically demanding.',
    seeAlso: ['lucena-position', 'philidor-position', 'endgame']
  }
];
