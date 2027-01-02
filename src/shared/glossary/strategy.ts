import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Strategy category. */
export const STRATEGY_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'tempo',
    term: 'Tempo',
    category: 'Strategy',
    definition:
      'One move as a unit of time. Gaining a tempo means making a threat that forces the opponent to spend a move responding; losing a tempo means wasting one.',
    seeAlso: ['initiative', 'zwischenzug']
  },
  {
    id: 'initiative',
    term: 'Initiative',
    category: 'Strategy',
    definition:
      'The ability to set the agenda by making threats and forcing the opponent to react.',
    seeAlso: ['tempo', 'king-safety']
  },
  {
    id: 'development',
    term: 'Development',
    category: 'Strategy',
    definition:
      'Bringing pieces from their starting squares into active positions. Faster development usually means a lead in the initiative.',
    seeAlso: ['tempo', 'center']
  },
  {
    id: 'king-safety',
    term: 'King safety',
    category: 'Strategy',
    definition:
      'Keeping the king protected, usually by castling and by keeping a solid pawn shelter in front of it.',
    seeAlso: ['castling', 'initiative', 'prophylaxis']
  },
  {
    id: 'prophylaxis',
    term: 'Prophylaxis',
    category: 'Strategy',
    definition:
      "Preventing the opponent's plans before they happen, often by a quiet move that takes away their best idea.",
    seeAlso: ['king-safety', 'positional-play']
  },
  {
    id: 'positional-play',
    term: 'Positional play',
    category: 'Strategy',
    definition:
      'Improving piece placement, pawn structure, and piece activity for a lasting advantage rather than forcing immediate tactics.',
    aliases: ['positional'],
    seeAlso: ['strategy', 'pawn-structure', 'piece-activity']
  },
  {
    id: 'strategy',
    term: 'Strategy',
    category: 'Strategy',
    definition:
      'The long-term plan behind a series of moves, in contrast to tactics, which are short forcing sequences.',
    seeAlso: ['positional-play', 'tactic']
  },
  {
    id: 'space',
    term: 'Space',
    category: 'Strategy',
    definition:
      'The amount of territory a player controls, especially in the centre. More space gives pieces room to move and can restrict the opponent.',
    seeAlso: ['center', 'pawn-structure']
  },
  {
    id: 'center',
    term: 'Center',
    category: 'Strategy',
    definition:
      'The four central squares d4, e4, d5, and e5 (sometimes extended to c3–f6). Pieces placed there are more active and control more squares.',
    seeAlso: ['space', 'development']
  },
  {
    id: 'pawn-structure',
    term: 'Pawn structure',
    category: 'Strategy',
    definition:
      'The arrangement of the pawns. Pawns cannot move backwards, so structural weaknesses such as isolated or doubled pawns shape the whole game.',
    aliases: ['pawn formation'],
    seeAlso: ['isolated-pawn', 'doubled-pawns', 'passed-pawn']
  },
  {
    id: 'isolated-pawn',
    term: 'Isolated pawn',
    category: 'Strategy',
    definition:
      'A pawn with no friendly pawns on the adjacent files. It cannot be defended by another pawn, so it is often a target.',
    seeAlso: ['pawn-structure', 'doubled-pawns']
  },
  {
    id: 'doubled-pawns',
    term: 'Doubled pawns',
    category: 'Strategy',
    definition:
      'Two pawns of the same colour on the same file. They cannot defend each other and often limit mobility.',
    seeAlso: ['pawn-structure', 'isolated-pawn']
  },
  {
    id: 'passed-pawn',
    term: 'Passed pawn',
    category: 'Strategy',
    definition:
      'A pawn with no enemy pawns on its file or on the adjacent files ahead of it, giving it a clear path toward promotion.',
    seeAlso: ['promotion', 'endgame', 'blockade']
  },
  {
    id: 'outpost',
    term: 'Outpost',
    category: 'Strategy',
    definition:
      'A square occupied by a knight (or another piece) that is protected by a pawn and cannot be attacked by an enemy pawn.',
    seeAlso: ['knight', 'pawn-structure']
  },
  {
    id: 'open-file',
    term: 'Open file',
    category: 'Strategy',
    definition: 'A file with no pawns of either colour. Rooks and queens are active on open files.',
    seeAlso: ['half-open-file', 'rook']
  },
  {
    id: 'half-open-file',
    term: 'Half-open file',
    category: 'Strategy',
    definition:
      'A file that contains no pawns of one colour but at least one enemy pawn, giving that side a line to attack the pawn.',
    seeAlso: ['open-file', 'rook']
  },
  {
    id: 'exchange',
    term: 'Exchange',
    category: 'Strategy',
    definition:
      'Trading pieces of equal value, or specifically winning a rook for a bishop or knight ("winning the exchange").',
    seeAlso: ['exchange-sacrifice', 'piece-value']
  },
  {
    id: 'material',
    term: 'Material',
    category: 'Strategy',
    definition:
      'The total value of the pieces a player has on the board. Being ahead in material is a concrete advantage.',
    seeAlso: ['piece-value', 'compensation']
  },
  {
    id: 'compensation',
    term: 'Compensation',
    category: 'Strategy',
    definition:
      'The positional, attacking, or structural benefits a player receives in return for sacrificing material.',
    seeAlso: ['sacrifice', 'material', 'initiative']
  },
  {
    id: 'piece-activity',
    term: 'Piece activity',
    category: 'Strategy',
    definition:
      "How mobile and useful a player's pieces are. Active pieces control more squares and create more threats.",
    seeAlso: ['positional-play', 'development']
  },
  {
    id: 'good-bishop',
    term: 'Good bishop',
    category: 'Strategy',
    definition:
      'A bishop whose own pawns stand mostly on the opposite colour squares, leaving it free to move and attack.',
    seeAlso: ['bad-bishop', 'bishop', 'opposite-colored-bishops']
  },
  {
    id: 'bad-bishop',
    term: 'Bad bishop',
    category: 'Strategy',
    definition:
      'A bishop blocked or restricted by its own pawns standing on the same colour squares.',
    seeAlso: ['good-bishop', 'bishop']
  },
  {
    id: 'opposite-colored-bishops',
    term: 'Opposite-colored bishops',
    category: 'Strategy',
    definition:
      "A position where each side's bishop travels on a different colour, as after one side's dark-squared bishop trade. The bishops never meet, so endgames with them are often drawish while middlegames can stay sharp.",
    aliases: ['opposite bishops'],
    seeAlso: ['bishop', 'endgame']
  },
  {
    id: 'fianchetto',
    term: 'Fianchetto',
    category: 'Strategy',
    definition:
      "Developing a bishop to the long diagonal by moving the knight's pawn one or two squares first, as with ...g6 and ...Bg7.",
    seeAlso: ['bishop', 'hypermodern', 'kings-indian']
  },
  {
    id: 'blockade',
    term: 'Blockade',
    category: 'Strategy',
    definition:
      'Stopping a passed pawn by placing a piece — ideally a knight — directly in front of it, where the pawn cannot attack it.',
    seeAlso: ['passed-pawn', 'endgame']
  },
  {
    id: 'rook-on-seventh',
    term: 'Rook on the seventh',
    category: 'Strategy',
    definition:
      "A rook on the opponent's second rank (the seventh from the player's view), where it attacks pawns and confines the enemy king. Often called a rook on the seventh rank.",
    seeAlso: ['rook', 'endgame']
  },
  {
    id: 'open-game',
    term: 'Open game',
    category: 'Strategy',
    definition:
      'A position with few central pawns and many open lines, usually leading to fast, tactical play. The term also describes openings like 1.e4 e5.',
    seeAlso: ['closed-game', 'tactic']
  },
  {
    id: 'closed-game',
    term: 'Closed game',
    category: 'Strategy',
    definition:
      'A position with locked or interlocking pawn chains and few open lines, where manoeuvring and planning matter more than immediate tactics.',
    seeAlso: ['open-game', 'positional-play']
  }
];
