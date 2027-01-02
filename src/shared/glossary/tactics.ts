import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Tactics category. */
export const TACTIC_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'tactic',
    term: 'Tactic',
    category: 'Tactics',
    definition:
      'A short forcing sequence of moves that wins material, improves the position, or delivers checkmate. Tactics usually start with a threat or a double attack.',
    aliases: ['tactics'],
    seeAlso: ['combination', 'fork', 'pin', 'skewer']
  },
  {
    id: 'fork',
    term: 'Fork',
    category: 'Tactics',
    definition:
      'One piece attacks two or more enemy pieces at the same time, so only one can be saved. Knights are especially effective at forking major pieces.',
    aliases: ['double attack'],
    seeAlso: ['double-attack', 'pin', 'skewer']
  },
  {
    id: 'pin',
    term: 'Pin',
    category: 'Tactics',
    definition:
      'An attacked piece cannot move because something more valuable — often the king — sits behind it on the same line. A piece pinned to the king is in an absolute pin and cannot legally move.',
    aliases: ['absolute pin', 'relative pin'],
    seeAlso: ['skewer', 'x-ray', 'discovered-attack']
  },
  {
    id: 'skewer',
    term: 'Skewer',
    category: 'Tactics',
    definition:
      'A line piece attacks a valuable piece that must move, exposing a less valuable piece behind it to capture. It is a pin in reverse.',
    seeAlso: ['pin', 'x-ray']
  },
  {
    id: 'discovered-attack',
    term: 'Discovered attack',
    category: 'Tactics',
    definition:
      'Moving one piece uncovers an attack from a friendly piece behind it. The moving piece can create a second threat at the same time.',
    seeAlso: ['discovered-check', 'double-check']
  },
  {
    id: 'discovered-check',
    term: 'Discovered check',
    category: 'Tactics',
    definition:
      'A discovered attack that gives check: moving one piece reveals a line piece checking the king behind it.',
    seeAlso: ['discovered-attack', 'double-check', 'check']
  },
  {
    id: 'double-check',
    term: 'Double check',
    category: 'Tactics',
    definition:
      'Two pieces check the king at the same time. Only a king move can answer a double check, because no single capture or block can stop both attacks.',
    seeAlso: ['discovered-check', 'check']
  },
  {
    id: 'double-attack',
    term: 'Double attack',
    category: 'Tactics',
    definition:
      'A move that creates two threats at once. A fork is a double attack by one piece; a discovered attack can create one with two pieces.',
    seeAlso: ['fork', 'discovered-attack']
  },
  {
    id: 'deflection',
    term: 'Deflection',
    category: 'Tactics',
    definition:
      'Forcing a defending piece away from the square or duty it is guarding — by attack, capture, or sacrifice — so another threat lands.',
    seeAlso: ['decoy', 'overloading', 'sacrifice']
  },
  {
    id: 'decoy',
    term: 'Decoy',
    category: 'Tactics',
    definition:
      'Luring an enemy piece onto a square where it becomes a target, often by a sacrifice.',
    seeAlso: ['deflection', 'sacrifice']
  },
  {
    id: 'sacrifice',
    term: 'Sacrifice',
    category: 'Tactics',
    definition:
      'Giving up material for a greater return in the position, such as an attack, initiative, or forced checkmate. The sacrifice may be sound or merely practical depending on whether the compensation is real.',
    aliases: ['sac'],
    seeAlso: ['exchange-sacrifice', 'compensation']
  },
  {
    id: 'exchange-sacrifice',
    term: 'Exchange sacrifice',
    category: 'Tactics',
    definition:
      'Giving up a rook for a bishop or knight in return for positional or tactical gains such as a strong attack or a dominant piece.',
    aliases: ['exchange sac'],
    seeAlso: ['exchange', 'sacrifice']
  },
  {
    id: 'zugzwang',
    term: 'Zugzwang',
    category: 'Tactics',
    definition:
      'A position where the player to move would rather pass, because every legal move worsens their position. Zugzwang is most common in pawn endgames.',
    seeAlso: ['endgame', 'opposition']
  },
  {
    id: 'zwischenzug',
    term: 'Zwischenzug',
    category: 'Tactics',
    definition:
      'An in-between move that interrupts the expected exchange or reply with a more forcing threat before returning to the original plan.',
    aliases: ['in-between move'],
    seeAlso: ['tempo', 'combination']
  },
  {
    id: 'overloading',
    term: 'Overloading',
    category: 'Tactics',
    definition:
      'A defender is asked to guard more squares or pieces than it can handle, so one of its duties fails.',
    seeAlso: ['deflection', 'double-attack']
  },
  {
    id: 'x-ray',
    term: 'X-ray',
    category: 'Tactics',
    definition:
      'An attack or defence that works through an enemy piece: a rook, bishop, or queen looks past a piece to a more valuable one behind it.',
    seeAlso: ['pin', 'skewer']
  },
  {
    id: 'perpetual-check',
    term: 'Perpetual check',
    category: 'Tactics',
    definition:
      'A repeated series of checks that the opponent cannot escape, usually ending in a draw by threefold repetition.',
    seeAlso: ['check', 'threefold-repetition', 'draw']
  },
  {
    id: 'back-rank-mate',
    term: 'Back-rank mate',
    category: 'Tactics',
    definition:
      'Checkmate delivered on the back rank (the first or eighth rank) by a rook or queen when the king is trapped there by its own pawns.',
    aliases: ['back rank mate'],
    seeAlso: ['checkmate', 'mating-net']
  },
  {
    id: 'smothered-mate',
    term: 'Smothered mate',
    category: 'Tactics',
    definition: 'A knight checkmate against a king that is completely boxed in by its own pieces.',
    seeAlso: ['checkmate', 'knight', 'mating-net']
  },
  {
    id: 'mating-net',
    term: 'Mating net',
    category: 'Tactics',
    definition:
      'A coordinated set of pieces and squares that leaves the enemy king with no escape from an upcoming checkmate.',
    seeAlso: ['checkmate', 'mate-in-n', 'back-rank-mate']
  },
  {
    id: 'mate-in-n',
    term: 'Mate in n',
    category: 'Tactics',
    definition:
      'A position where the side to move can force checkmate in at most n moves regardless of the defence. "Mate in 2" means a forced mate in two moves by the attacker.',
    aliases: ['mate in 2', 'mate in 3'],
    seeAlso: ['mating-net', 'checkmate', 'forced-mate']
  },
  {
    id: 'combination',
    term: 'Combination',
    category: 'Tactics',
    definition:
      'A forced sequence of moves that blends tactical ideas — such as a sacrifice, discovered attack, and fork — to reach a specific goal.',
    seeAlso: ['tactic', 'sacrifice', 'zwischenzug']
  }
];
