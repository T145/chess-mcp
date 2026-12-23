import { CHESSCOM } from './boardProvenance.js';
import type { BoardBackgroundDefinition } from './boardTypes.js';

/**
 * Backdrops from the monthly bot drops: each drop publishes its artwork as
 * `background.png` beside the pieces. Names follow the same drop calendar as the
 * cosmetic piece sets in `pieceThemeCatalog.ts`, so a backdrop and its pieces
 * read alike.
 * The final entries carry explicit source URLs: the Beast Games stage and
 * Chess.com's library Classic backdrop.
 */
export const BOARD_BACKGROUNDS: readonly BoardBackgroundDefinition[] = [
  {
    ...CHESSCOM,
    id: 'bg-drtgi',
    name: 'November 2023',
    file: 'background.jpg'
  },
  {
    ...CHESSCOM,
    id: 'bg-svz3x',
    name: 'Holiday 2023',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-rrjdj',
    name: 'February 2024',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-znjp6',
    name: 'April 2024',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-uhprt',
    name: 'May 2024',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-wtegm',
    name: 'June 2024',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-8lw0n',
    name: 'June 2024 II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-vwukn',
    name: 'July 2024',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-61xvv',
    name: 'August 2024',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-gspbt',
    name: 'August 2024 II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-wdhhh',
    name: 'September 2024',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-xhh63',
    name: 'Halloween 2024',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-txnua',
    name: 'Halloween 2024 II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-wml8e',
    name: "Valentine's 2025",
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-e42vh',
    name: "Valentine's 2025 II",
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-c4wi9',
    name: 'March 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-u3kbo',
    name: 'March 2025 II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-xj4jv',
    name: 'April 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-fxxwk',
    name: 'May 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-1lpu7',
    name: 'June 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-cgjon',
    name: 'July 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-4hr2r',
    name: 'August 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-k0t5n',
    name: 'August 2025 II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-omhgh',
    name: 'September 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-zzqhc',
    name: 'September 2025 II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-ny2xi',
    name: 'September 2025 III',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-3alri',
    name: 'September 2025 IV',
    file: 'background.jpg'
  },
  {
    ...CHESSCOM,
    id: 'bg-rpxrg',
    name: 'Halloween 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-6cob7',
    name: 'Halloween 2025 II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-138al',
    name: 'Halloween 2025 III',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-fzuza',
    name: 'November 2025',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-ftebi',
    name: 'Holiday',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-smhag',
    name: 'Holiday II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-lty94',
    name: 'January 2026',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-2601n',
    name: 'January 2026 II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-fonit',
    name: 'Winter Athletes',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-tdovi',
    name: 'K-Pop',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-s40ch',
    name: 'The Circus',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-yry89',
    name: 'May 2026',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-ckv59',
    name: 'Aliens',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-1955a',
    name: 'The Woods',
    file: 'background.jpg'
  },
  {
    ...CHESSCOM,
    id: 'bg-b176i',
    name: 'The Odyssey',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-i45ej',
    name: 'Band Class',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-t6jkb',
    name: 'Band Class II',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-aahha',
    name: 'Cryptids',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-wxc0m',
    name: 'Grand Chess Auto',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-d65et',
    name: 'Endgame Heroes',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-trap-door',
    name: 'Beast Games',
    file: 'background.png',
    url: 'https://assets-themes.chess.com/image/backgrounds/trap_door/background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-classic',
    name: 'Classic',
    file: 'background.jpeg',
    url: 'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large/classic.jpeg'
  }
];
