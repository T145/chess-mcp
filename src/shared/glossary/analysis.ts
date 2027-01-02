import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Analysis & Ratings category. */
export const ANALYSIS_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'accuracy',
    term: 'Accuracy',
    category: 'Analysis & Ratings',
    definition:
      "A percentage (0–100) used in game review to summarise how close a player's moves came to the engine's best choices.",
    seeAlso: ['game-review', 'evaluation', 'centipawn']
  },
  {
    id: 'centipawn',
    term: 'Centipawn',
    category: 'Analysis & Ratings',
    definition:
      'One hundredth of a pawn, the usual unit for an engine evaluation. Positive means White is better; 100 roughly equals a one-pawn advantage.',
    aliases: ['cp'],
    seeAlso: ['evaluation', 'eval-bar']
  },
  {
    id: 'evaluation',
    term: 'Evaluation',
    category: 'Analysis & Ratings',
    definition:
      "The engine's numerical judgement of a position, usually in centipawns from White's point of view. Positive favors White; negative favors Black.",
    aliases: ['eval'],
    seeAlso: ['centipawn', 'eval-bar', 'win-probability']
  },
  {
    id: 'eval-bar',
    term: 'Eval bar',
    category: 'Analysis & Ratings',
    definition:
      'The vertical bar beside the board that shows the evaluation as a proportion of white and black space.',
    seeAlso: ['evaluation', 'centipawn']
  },
  {
    id: 'blunder',
    term: 'Blunder',
    category: 'Analysis & Ratings',
    definition:
      'A serious mistake that changes the outcome of the game or throws away a large advantage.',
    aliases: ['??'],
    seeAlso: ['mistake', 'inaccuracy', 'game-review']
  },
  {
    id: 'mistake',
    term: 'Mistake',
    category: 'Analysis & Ratings',
    definition:
      'A move that gives away a significant part of the evaluation — less severe than a blunder but clearly harmful.',
    aliases: ['?'],
    seeAlso: ['blunder', 'inaccuracy', 'game-review']
  },
  {
    id: 'inaccuracy',
    term: 'Inaccuracy',
    category: 'Analysis & Ratings',
    definition:
      'A move that is not quite best but loses only a little evaluation — a minor inaccuracy.',
    aliases: ['?!'],
    seeAlso: ['mistake', 'blunder', 'game-review']
  },
  {
    id: 'brilliant',
    term: 'Brilliant',
    category: 'Analysis & Ratings',
    definition:
      'A move label for a strong, often unexpected or sacrificial move that is clearly better than ordinary alternatives.',
    aliases: ['!!'],
    seeAlso: ['sacrifice', 'game-review']
  },
  {
    id: 'best-move',
    term: 'Best move',
    category: 'Analysis & Ratings',
    definition: "The engine's top-ranked move for the side to move in a position.",
    seeAlso: ['engine-line', 'principal-variation']
  },
  {
    id: 'engine',
    term: 'Engine',
    category: 'Analysis & Ratings',
    definition:
      'A computer chess program that calculates moves and evaluations, such as Stockfish. This app runs its engines locally.',
    aliases: ['chess engine'],
    seeAlso: ['stockfish', 'maia', 'engine-line']
  },
  {
    id: 'engine-line',
    term: 'Engine line',
    category: 'Analysis & Ratings',
    definition:
      'A suggested continuation from the engine, usually shown with its evaluation — for example a whole sequence of moves from the principal variation.',
    seeAlso: ['principal-variation', 'best-move', 'engine']
  },
  {
    id: 'principal-variation',
    term: 'Principal variation',
    category: 'Analysis & Ratings',
    definition:
      'The main line of play the engine considers best for both sides from the current position.',
    aliases: ['pv'],
    seeAlso: ['engine-line', 'best-move']
  },
  {
    id: 'depth',
    term: 'Depth',
    category: 'Analysis & Ratings',
    definition:
      'How many half-moves (plies) the engine has searched ahead. A higher depth generally means a more reliable evaluation, at the cost of time.',
    aliases: ['ply', 'plies'],
    seeAlso: ['engine', 'multipv']
  },
  {
    id: 'multipv',
    term: 'MultiPV',
    category: 'Analysis & Ratings',
    definition:
      'The number of best candidate lines the engine reports at once. MultiPV 3 shows the three best moves with their evaluations.',
    seeAlso: ['engine-line', 'depth']
  },
  {
    id: 'game-review',
    term: 'Game review',
    category: 'Analysis & Ratings',
    definition:
      'A post-game analysis that evaluates every move, labels mistakes and strong moves, and reports accuracy and key moments.',
    seeAlso: ['accuracy', 'blunder', 'mistake']
  },
  {
    id: 'tablebase',
    term: 'Tablebase',
    category: 'Analysis & Ratings',
    definition:
      'A database of exact win, draw, and loss results for endgames with few pieces (up to seven in the standard Syzygy set). It answers perfectly where an engine searches.',
    seeAlso: ['endgame', 'bishop-and-knight-mate']
  },
  {
    id: 'rating',
    term: 'Rating',
    category: 'Analysis & Ratings',
    definition:
      "A number representing a player's estimated strength. Higher ratings mean a stronger player; results against opponents move it up or down.",
    seeAlso: ['elo', 'glicko', 'puzzle-rating']
  },
  {
    id: 'elo',
    term: 'Elo',
    category: 'Analysis & Ratings',
    definition:
      'The rating system invented by Arpad Elo, where the expected score depends on the rating difference between the players. It is the most common rating system in chess.',
    aliases: ['elo rating'],
    seeAlso: ['rating', 'glicko']
  },
  {
    id: 'glicko',
    term: 'Glicko',
    category: 'Analysis & Ratings',
    definition:
      'A rating system that tracks not only a rating but also its uncertainty (rating deviation), so new players converge faster. Lichess uses Glicko-2.',
    aliases: ['glicko-2'],
    seeAlso: ['rating', 'elo']
  },
  {
    id: 'puzzle-rating',
    term: 'Puzzle rating',
    category: 'Analysis & Ratings',
    definition:
      'A rating earned by solving tactical puzzles, separate from game ratings. In this app it updates once per puzzle for signed-in accounts.',
    seeAlso: ['rating', 'game-review']
  },
  {
    id: 'performance-rating',
    term: 'Performance rating',
    category: 'Analysis & Ratings',
    definition:
      "The rating a player performed at over a set of games, estimated from their results against opponents' ratings.",
    seeAlso: ['rating', 'accuracy']
  },
  {
    id: 'win-probability',
    term: 'Win probability',
    category: 'Analysis & Ratings',
    definition:
      'The estimated chance of winning a position, derived from the engine evaluation. It is useful for explaining accuracy and turning points.',
    seeAlso: ['evaluation', 'accuracy']
  },
  {
    id: 'forced-mate',
    term: 'Forced mate',
    category: 'Analysis & Ratings',
    definition:
      'A sequence of checks and threats that ends in checkmate no matter what the defender tries.',
    seeAlso: ['mate-in-n', 'checkmate', 'engine-line']
  },
  {
    id: 'stockfish',
    term: 'Stockfish',
    category: 'Analysis & Ratings',
    definition: 'A free, open-source chess engine used for analysis and review in this app.',
    seeAlso: ['engine', 'maia']
  },
  {
    id: 'maia',
    term: 'Maia',
    category: 'Analysis & Ratings',
    definition:
      'A human-like neural-network chess engine that plays at a chosen rating level and models how humans of that strength choose moves.',
    seeAlso: ['engine', 'stockfish']
  }
];
