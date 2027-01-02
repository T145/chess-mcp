import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Openings category. */
export const OPENING_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'opening',
    term: 'Opening',
    category: 'Openings',
    definition:
      'The first phase of a game, where players develop pieces, contest the centre, and castle. It usually ends once pieces have left their starting squares and the kings are safe.',
    seeAlso: ['development', 'theory', 'opening-repertoire']
  },
  {
    id: 'gambit',
    term: 'Gambit',
    category: 'Openings',
    definition:
      'An opening sacrifice, usually of a pawn, offered to gain rapid development and the initiative.',
    seeAlso: ['sacrifice', 'initiative', 'queens-gambit']
  },
  {
    id: 'variation',
    term: 'Variation',
    category: 'Openings',
    definition: 'A specific sequence of moves branching from an opening or earlier position.',
    seeAlso: ['main-line', 'theory']
  },
  {
    id: 'main-line',
    term: 'Main line',
    category: 'Openings',
    definition:
      'The principal, most respected or most heavily analysed continuation of an opening or variation.',
    aliases: ['mainline'],
    seeAlso: ['variation', 'theory']
  },
  {
    id: 'transposition',
    term: 'Transposition',
    category: 'Openings',
    definition:
      'Reaching the same position through a different order of moves, often letting a player steer the game into a preferred opening.',
    seeAlso: ['opening', 'theory']
  },
  {
    id: 'theory',
    term: 'Theory',
    category: 'Openings',
    definition:
      'Established opening knowledge: the moves and plans that have been analysed and played extensively.',
    aliases: ['opening theory'],
    seeAlso: ['book-move', 'out-of-book', 'novelty']
  },
  {
    id: 'book-move',
    term: 'Book move',
    category: 'Openings',
    definition:
      'A move that follows known opening theory, as recorded in opening books and databases.',
    seeAlso: ['theory', 'out-of-book']
  },
  {
    id: 'out-of-book',
    term: 'Out of book',
    category: 'Openings',
    definition:
      'The point where a game leaves the recorded opening lines and the players must think for themselves.',
    seeAlso: ['book-move', 'theory']
  },
  {
    id: 'novelty',
    term: 'Novelty',
    category: 'Openings',
    definition:
      'A previously unrecorded move introduced in a known opening line, often prepared at home.',
    seeAlso: ['theory', 'book-move']
  },
  {
    id: 'opening-repertoire',
    term: 'Opening repertoire',
    category: 'Openings',
    definition: 'The set of openings a player prepares and plays regularly as White and as Black.',
    seeAlso: ['opening', 'theory']
  },
  {
    id: 'eco',
    term: 'ECO code',
    category: 'Openings',
    definition:
      'A classification code from the Encyclopaedia of Chess Openings, such as B90 for the Sicilian Najdorf. It groups openings into families.',
    aliases: ['eco', 'encyclopaedia of chess openings'],
    seeAlso: ['opening']
  },
  {
    id: 'italian-game',
    term: 'Italian Game',
    category: 'Openings',
    definition:
      '1.e4 e5 2.Nf3 Nc6 3.Bc4: a classical opening where White develops the bishop to its most active diagonal and aims at f7.',
    seeAlso: ['ruy-lopez', 'opening']
  },
  {
    id: 'ruy-lopez',
    term: 'Ruy Lopez',
    category: 'Openings',
    definition:
      '1.e4 e5 2.Nf3 Nc6 3.Bb5: also called the Spanish Opening, White pressures the knight defending e5 and builds long-term influence in the centre. One of the oldest and most analysed openings.',
    aliases: ['spanish opening', 'spanish game'],
    seeAlso: ['italian-game', 'opening']
  },
  {
    id: 'sicilian-defence',
    term: 'Sicilian Defence',
    category: 'Openings',
    definition:
      '1.e4 c5: Black answers 1.e4 with an asymmetric pawn move, creating unbalanced positions and counterplay on the queenside.',
    aliases: ['sicilian defense', 'sicilian'],
    seeAlso: ['opening', 'open-game']
  },
  {
    id: 'queens-gambit',
    term: "Queen's Gambit",
    category: 'Openings',
    definition:
      "1.d4 d5 2.c4: White offers the c-pawn to lure Black's d-pawn away from the centre. Accepted and declined forms are both common.",
    aliases: ["queen's gambit accepted", "queen's gambit declined", 'qga', 'qgd'],
    seeAlso: ['gambit', 'opening']
  },
  {
    id: 'kings-indian',
    term: "King's Indian Defence",
    category: 'Openings',
    definition:
      '1.d4 Nf6 2.c4 g6 followed by ...Bg7 and ...d6: Black lets White build a broad centre, then attacks it with pieces and pawn breaks.',
    aliases: ["king's indian defense", "king's indian"],
    seeAlso: ['fianchetto', 'hypermodern']
  },
  {
    id: 'london-system',
    term: 'London System',
    category: 'Openings',
    definition:
      'A solid setup for White with d4, Nf3, Bf4, e3, and Bd3 (or Be2), aiming to develop safely and play a straightforward plan.',
    aliases: ['london'],
    seeAlso: ['opening', 'positional-play']
  },
  {
    id: 'hypermodern',
    term: 'Hypermodern',
    category: 'Openings',
    definition:
      'A school of opening play that controls the centre from afar with long-range pieces and pawn breaks, inviting the opponent to occupy the centre and then attacking it.',
    seeAlso: ['fianchetto', 'kings-indian', 'center']
  }
];
