import { CHESSCOM } from './boardProvenance.js';
import type { BoardBackgroundDefinition } from './boardTypes.js';

/** Chess.com's board-library originals all live under one folder on the CDN. */
const LIBRARY_BACKGROUND_BASE =
  'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large';

/** A backdrop from Chess.com's board-library originals. */
function libraryBackground(id: string, name: string, source: string): BoardBackgroundDefinition {
  const file: BoardBackgroundDefinition['file'] = source.endsWith('.jpg')
    ? 'background.jpg'
    : source.endsWith('.jpeg')
      ? 'background.jpeg'
      : 'background.png';
  return {
    ...CHESSCOM,
    id,
    name,
    file,
    url: `${LIBRARY_BACKGROUND_BASE}/${source}`
  };
}

/**
 * Backdrops from the monthly bot drops: each drop publishes its artwork as
 * `background.png` beside the pieces. Names follow the drop calendar of the
 * cosmetic piece sets in `pieceThemeCatalog.ts`, using the official event or bot
 * title where Chess.com published one. The Beast Games stage and the board-library
 * originals carry explicit source URLs.
 */
export const BOARD_BACKGROUNDS: readonly BoardBackgroundDefinition[] = [
  {
    ...CHESSCOM,
    id: 'bg-drtgi',
    name: 'Glass',
    file: 'background.jpg'
  },
  {
    ...CHESSCOM,
    id: 'bg-svz3x',
    name: 'CCT Finals 2023',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-rrjdj',
    name: 'Chessable Masters',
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
    name: 'Titled Cup 2024',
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
    name: "Bots - Martin's Family",
    file: 'background.png',
    // Game and course pages show the second artwork for the same theme.
    game: {
      file: 'background.png',
      url: 'https://assets-themes.chess.com/image/u3kbo/background.png'
    }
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
    name: 'BlitzChamps: Maryland',
    file: 'background.png'
  },
  {
    ...CHESSCOM,
    id: 'bg-ny2xi',
    name: 'FIDE World Rapid',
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
    name: 'Chess The Musical',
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
    name: 'Collegiate Chess League Spring',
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
  // Standard is Chess.com's default flat backdrop, the same art as the legacy Classic.
  libraryBackground('bg-standard', 'Standard', 'classic.jpeg'),
  libraryBackground('bg-light', 'Light', 'light.png'),
  libraryBackground('bg-wood', 'Wood', 'wood.png'),
  libraryBackground('bg-tournament', 'Tournament', 'tournament.png'),
  libraryBackground('bg-staunton', 'Staunton', 'staunton.png'),
  libraryBackground('bg-newspaper', 'Newspaper', 'newspaper.png'),
  libraryBackground('bg-tigers', 'Tigers', 'tigers.png'),
  libraryBackground('bg-nature', 'Nature', 'nature.png'),
  libraryBackground('bg-sky', 'Sky', 'sky.png'),
  libraryBackground('bg-cosmos', 'Cosmos', 'space.png'),
  libraryBackground('bg-ocean', 'Ocean', 'ocean.png'),
  libraryBackground('bg-metal', 'Metal', 'metal.png'),
  libraryBackground('bg-gothic', 'Gothic', 'gothic.png'),
  libraryBackground('bg-marble', 'Marble', 'marble.png'),
  libraryBackground('bg-neon', 'Neon', 'neon.png'),
  libraryBackground('bg-graffiti', 'Graffiti', 'graffiti.png'),
  libraryBackground('bg-bubblegum', 'Bubblegum', 'bubblegum.png'),
  libraryBackground('bg-lolz', 'Lolz', 'lolz.png'),
  libraryBackground('bg-8-bit', '8-Bit', '8_bit.jpg'),
  libraryBackground('bg-bases', 'Bases', 'bases.jpg'),
  libraryBackground('bg-blues', 'Blues', 'blues.jpg'),
  libraryBackground('bg-dash', 'Dash', 'dash.jpg'),
  libraryBackground('bg-icy-sea', 'Icy Sea', 'icy_sea.png'),
  libraryBackground('bg-walnut', 'Walnut', 'walnut.jpg'),
  libraryBackground('bg-game-room', 'Game Room', 'game_room.png'),
  libraryBackground(
    'bg-collegiate-chess-league-fall',
    'Collegiate Chess League Fall',
    'event_ccl.png'
  ),
  libraryBackground('bg-clans', 'Clans', 'clans.jpg'),
  libraryBackground('bg-royale', 'Royale', 'royale.jpg'),
  libraryBackground('bg-classic', 'Classic', 'classic.jpeg')
];
