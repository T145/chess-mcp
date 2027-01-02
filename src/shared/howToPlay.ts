/**
 * The beginner's guide shown on the Learn page. Kept as plain data so the
 * sections, diagrams, and links can be tested without rendering.
 */
export type HowToPlayBlock =
  | { readonly type: 'paragraph'; readonly text: string }
  | { readonly type: 'list'; readonly items: readonly string[] }
  | {
      readonly type: 'diagram';
      readonly fen: string;
      readonly caption: string;
      readonly highlight?: readonly string[];
    };

export interface HowToPlayLink {
  readonly label: string;
  /** An in-app route, e.g. "/puzzles". */
  readonly to: string;
}

export interface HowToPlaySection {
  readonly id: string;
  readonly title: string;
  readonly intro: string;
  readonly blocks: readonly HowToPlayBlock[];
  readonly links?: readonly HowToPlayLink[];
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const HOW_TO_PLAY_SECTIONS: readonly HowToPlaySection[] = [
  {
    id: 'board-and-setup',
    title: 'The board and starting position',
    intro:
      'Chess is played by two players on an 8×8 board. White moves first, then the players alternate making one move each.',
    blocks: [
      {
        type: 'paragraph',
        text: "The board has 64 squares in two colours. Files are the vertical columns labelled a to h from White's left to right, and ranks are the horizontal rows numbered 1 to 8 from White's side."
      },
      {
        type: 'diagram',
        fen: START_FEN,
        caption:
          "The starting position. White's pieces occupy the bottom two ranks and Black's the top two."
      },
      {
        type: 'list',
        items: [
          'Each side starts with 16 pieces: eight pawns, two rooks, two knights, two bishops, one queen, and one king.',
          'The queen starts on her own colour: d1 for White and d8 for Black. The white king starts on e1 and the black king on e8.',
          "From White's view a1 is a dark square. Each player has a light square in their right-hand corner."
        ]
      }
    ]
  },
  {
    id: 'how-the-pieces-move',
    title: 'How the pieces move',
    intro:
      'Every piece has its own way of moving. Except for the knight, no piece may jump over another, and no piece may land on a square occupied by a friendly piece.',
    blocks: [
      {
        type: 'list',
        items: [
          'King — one square in any direction: up, down, sideways, or diagonally.',
          'Queen — any number of squares along a rank, file, or diagonal.',
          'Rook — any number of squares along a rank or file.',
          'Bishop — any number of squares diagonally. Each bishop starts on one colour and stays on it.',
          'Knight — an L-shape: two squares along a rank or file and then one square perpendicular. It jumps over any pieces in the way.',
          'Pawn — one square forward, or two squares forward from its starting square if both are empty. Pawns capture one square diagonally forward and never move backwards.'
        ]
      },
      {
        type: 'paragraph',
        text: 'A piece captures an enemy piece by moving onto its square and removing it from the board.'
      },
      {
        type: 'diagram',
        fen: '4k3/8/8/8/3N4/8/8/4K3 w - - 0 1',
        caption:
          'A knight on d4 attacks the eight squares its L-shaped jump reaches: b3, b5, c2, c6, e2, e6, f3, and f5.'
      }
    ]
  },
  {
    id: 'check-and-checkmate',
    title: 'Check and checkmate',
    intro:
      'The king is never captured. Instead, attacking it creates check, and the game ends when the king cannot escape.',
    blocks: [
      {
        type: 'paragraph',
        text: 'A king is in check when an enemy piece attacks its square. The player in check must answer immediately: move the king to a safe square, capture the attacking piece, or block the line of attack.'
      },
      {
        type: 'paragraph',
        text: 'If no legal move removes the check, the king is checkmated and the opponent wins. Checkmate ends the game at once. You may never make a move that leaves your own king in check.'
      },
      {
        type: 'diagram',
        fen: 'R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1',
        caption:
          "Back-rank checkmate: the rook checks along the eighth rank, and Black's own pawns leave the king with no escape square."
      },
      {
        type: 'paragraph',
        text: 'If the player to move has no legal move but is not in check, the game is a draw by stalemate.'
      }
    ]
  },
  {
    id: 'special-moves',
    title: 'Special moves',
    intro:
      'Three special moves change how pieces normally move. All three follow strict conditions.',
    blocks: [
      {
        type: 'paragraph',
        text: 'Castling is the only move that moves two pieces at once: the king slides two squares toward a rook, and the rook jumps to the square beside the king. You may castle only if neither the king nor that rook has moved, every square between them is empty, the king is not in check, and the king does not pass through or land on an attacked square. O-O is kingside castling and O-O-O is queenside castling.'
      },
      {
        type: 'diagram',
        fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1',
        caption:
          "Both sides can still castle on either wing here: White's king goes to g1 with O-O or to c1 with O-O-O, and the rook moves beside it."
      },
      {
        type: 'paragraph',
        text: 'En passant is a pawn capture available only on the move immediately after an enemy pawn advances two squares. Your pawn captures it as though it had moved only one square, landing on the square it skipped.'
      },
      {
        type: 'diagram',
        fen: 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
        caption: 'After 1.e4 a6 2.e5 d5, White may capture the d5 pawn en passant with exd6.'
      },
      {
        type: 'paragraph',
        text: 'Promotion happens when a pawn reaches the far rank: rank 8 for White and rank 1 for Black. It must become a queen, rook, bishop, or knight of the same colour. Choosing anything other than a queen is called underpromotion.'
      },
      {
        type: 'diagram',
        fen: '8/4P3/8/8/8/8/4k3/6K1 w - - 0 1',
        caption:
          'The white pawn on e7 is one step from promotion: moving to e8 turns it into a queen, rook, bishop, or knight.'
      }
    ]
  },
  {
    id: 'how-games-end',
    title: 'How games end',
    intro: 'A game ends with a win for one player or with a draw.',
    blocks: [
      {
        type: 'list',
        items: [
          'Checkmate — the player to move is in check and has no legal answer; the opponent wins.',
          'Resignation — a player concedes the game and the opponent wins.',
          "Timeout — a player's clock runs out and the opponent wins, unless the opponent cannot possibly checkmate, in which case the game is drawn.",
          'Stalemate — the player to move has no legal move and is not in check; the game is drawn.',
          'Draw by agreement — both players accept a draw offer.',
          'Threefold repetition — the same position, with the same side to move, castling rights, and en passant rights, occurs three times; either player may claim a draw.',
          'Fifty-move rule — each player has made 50 moves with no pawn move and no capture; either player may claim a draw.',
          'Insufficient material — neither player can possibly checkmate with the material left, such as king against king; the game is drawn.'
        ]
      }
    ]
  },
  {
    id: 'notation',
    title: 'Chess notation',
    intro: 'Chess moves are written in algebraic notation so a game can be recorded and replayed.',
    blocks: [
      {
        type: 'paragraph',
        text: 'Standard algebraic notation (SAN) names the piece and its destination square. Piece letters are K (king), Q (queen), R (rook), B (bishop), and N (knight); pawns have no letter.'
      },
      {
        type: 'list',
        items: [
          'Nf3 — a knight moves to f3. exd5 — a pawn on the e-file captures on d5, where x marks a capture.',
          'O-O castles kingside; O-O-O castles queenside.',
          'e8=Q promotes a pawn to a queen; e8=N would promote it to a knight.',
          '+ marks check and # marks checkmate, as in Qxh7+ or Qh7#.',
          'Moves are numbered in pairs: 1. e4 e5 2. Nf3 Nc6 means White and Black made their first move, then each made their second.'
        ]
      },
      {
        type: 'paragraph',
        text: 'This app also accepts UCI notation, which names the from and to squares, such as e2e4 or e7e8q. Positions are written as FEN strings and whole games as PGN.'
      }
    ]
  },
  {
    id: 'playing-here',
    title: 'Playing in this app',
    intro:
      'This is a local chess app with an MCP server for AI agents. Everything runs on this machine.',
    blocks: [
      {
        type: 'list',
        items: [
          'New game — open the New menu in the sidebar. Choose a human opponent to share a link or an agent prompt with, a local bot, an LLM agent playing a bot, or two bots to watch. Pick a time control or no clock.',
          'Agents play over MCP at /mcp; course authoring agents use /mcp/courses. Copy the agent prompt from a game page to start one.',
          'Game review — after a game ends, open its Review tab, or call review_game, to label every move and see accuracy, key moments, and an evaluation graph.',
          'Puzzles — train tactics on a local puzzle index with rated solves, theme filters, and a puzzle rating for signed-in accounts.',
          'Analysis — use the analysis board to play both sides freely with engine lines, or load a saved game or the opening book.',
          'Classroom — author and take courses with interactive lessons, lessons to read, videos, and quizzes.',
          'Accounts — sign in from the sidebar to keep your games, puzzle rating, and preferences across browsers.'
        ]
      }
    ],
    links: [
      { label: 'Puzzles', to: '/puzzles' },
      { label: 'Analysis', to: '/analysis' },
      { label: 'Classroom', to: '/classroom' }
    ]
  }
];
