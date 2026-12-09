import type { PieceThemeAssetStatus } from './pieceThemes.js';

/** Provenance shared by every board and backdrop this catalog ships. */
export interface BoardThemeMetadata {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly source: string;
  readonly sourceUrl: string;
}

/**
 * A board's square colours, plus the texture Chess.com renders for the same
 * style. The colours alone are enough to play on, so a board stays usable before
 * its texture has downloaded.
 */
export interface BoardThemeDefinition extends BoardThemeMetadata {
  readonly light: string;
  readonly dark: string;
  /** Chess.com texture slug, or null for a flat-colour board. */
  readonly texture: string | null;
}

/** A backdrop drawn behind the board, one per monthly bot drop. */
export interface BoardBackgroundDefinition extends BoardThemeMetadata {
  readonly file: 'background.png' | 'background.jpg';
}

/** A board as sent to the web app; `textureUrl` is null until the file is ready. */
export interface BoardThemeEntry extends BoardThemeDefinition {
  readonly textureUrl: string | null;
}

export interface BoardBackgroundEntry extends BoardBackgroundDefinition {
  readonly url: string;
}

export interface BoardCatalogResponse {
  readonly themes: readonly BoardThemeEntry[];
  readonly backgrounds: readonly BoardBackgroundEntry[];
  readonly status: PieceThemeAssetStatus;
}

const CHESSCOM = {
  author: 'Chess.com',
  license: 'All rights reserved',
  licenseUrl: 'https://www.chess.com/legal',
  source: 'Chess.com',
  sourceUrl: 'https://www.chess.com'
} as const;

/**
 * Square colours and textures taken from Chess.com's own board table. Several of
 * their styles resolve to the same picture (`wood`, `winboard` and `blackwhite`
 * reuse other slugs), so the list is de-duplicated by what is actually rendered.
 */
export const BOARD_THEMES: readonly BoardThemeDefinition[] = [
  {
    ...CHESSCOM,
    id: 'board-8_bit',
    name: '8 Bit',
    light: '#f3f3f4',
    dark: '#6a9b41',
    texture: '8_bit'
  },
  {
    ...CHESSCOM,
    id: 'board-bases',
    name: 'Bases',
    light: '#efcca1',
    dark: '#c26b38',
    texture: 'bases'
  },
  {
    ...CHESSCOM,
    id: 'board-blackwhite',
    name: 'Black & White',
    light: '#282f3f',
    dark: '#667188',
    texture: 'translucent'
  },
  {
    ...CHESSCOM,
    id: 'board-blue',
    name: 'Blue',
    light: '#ececd7',
    dark: '#4d6d92',
    texture: 'blue'
  },
  {
    ...CHESSCOM,
    id: 'board-brown',
    name: 'Brown',
    light: '#f0d9b5',
    dark: '#b58863',
    texture: 'brown'
  },
  {
    ...CHESSCOM,
    id: 'board-bubblegum',
    name: 'Bubblegum',
    light: '#fff3f3',
    dark: '#f9cdd3',
    texture: 'bubblegum'
  },
  {
    ...CHESSCOM,
    id: 'board-burled_wood',
    name: 'Burled Wood',
    light: '#d9b088',
    dark: '#895132',
    texture: 'burled_wood'
  },
  {
    ...CHESSCOM,
    id: 'board-checkers',
    name: 'Checkers',
    light: '#999999',
    dark: '#e3a6a9',
    texture: 'checkers'
  },
  {
    ...CHESSCOM,
    id: 'board-dark_wood',
    name: 'Wood',
    light: '#e7cdb2',
    dark: '#8d675e',
    texture: 'dark_wood'
  },
  {
    ...CHESSCOM,
    id: 'board-dash',
    name: 'Dash',
    light: '#bd9257',
    dark: '#6b3a27',
    texture: 'dash'
  },
  {
    ...CHESSCOM,
    id: 'board-default',
    name: 'Green',
    light: '#edeed1',
    dark: '#779952',
    texture: 'green'
  },
  {
    ...CHESSCOM,
    id: 'board-glass',
    name: 'Glass',
    light: '#667188',
    dark: '#282f3f',
    texture: 'glass'
  },
  {
    ...CHESSCOM,
    id: 'board-graffiti',
    name: 'Graffiti',
    light: '#aeaeae',
    dark: '#b96f18',
    texture: 'graffiti'
  },
  {
    ...CHESSCOM,
    id: 'board-grey',
    name: 'Light',
    light: '#dcdcdc',
    dark: '#aaaaaa',
    texture: 'light'
  },
  {
    ...CHESSCOM,
    id: 'board-icy_sea',
    name: 'Icy Sea',
    light: '#c5d5dc',
    dark: '#7a9db2',
    texture: 'icy_sea'
  },
  {
    ...CHESSCOM,
    id: 'board-lolz',
    name: 'Lolz',
    light: '#e0e9e9',
    dark: '#909898',
    texture: 'lolz'
  },
  {
    ...CHESSCOM,
    id: 'board-marble',
    name: 'Marble',
    light: '#c7bdaa',
    dark: '#706b66',
    texture: 'marble'
  },
  {
    ...CHESSCOM,
    id: 'board-metal',
    name: 'Metal',
    light: '#c9c9c9',
    dark: '#6e6e6e',
    texture: 'metal'
  },
  {
    ...CHESSCOM,
    id: 'board-natural',
    name: 'Tan',
    light: '#fce4b2',
    dark: '#d08b18',
    texture: 'tan'
  },
  {
    ...CHESSCOM,
    id: 'board-nature',
    name: 'Nature',
    light: '#c3d1a4',
    dark: '#8c976e',
    texture: 'translucent'
  },
  {
    ...CHESSCOM,
    id: 'board-neon',
    name: 'Neon',
    light: '#b9b9b9',
    dark: '#636363',
    texture: 'neon'
  },
  {
    ...CHESSCOM,
    id: 'board-newspaper',
    name: 'Newspaper',
    light: '#5a5956',
    dark: '#5a5956',
    texture: 'newspaper'
  },
  {
    ...CHESSCOM,
    id: 'board-orange',
    name: 'Orange',
    light: '#fce4b2',
    dark: '#d08b18',
    texture: 'orange'
  },
  {
    ...CHESSCOM,
    id: 'board-overlay',
    name: 'Overlay',
    light: '#4878a0',
    dark: '#789ebd',
    texture: 'overlay'
  },
  {
    ...CHESSCOM,
    id: 'board-parchment',
    name: 'Parchment',
    light: '#f0d9b5',
    dark: '#b58863',
    texture: 'parchment'
  },
  {
    ...CHESSCOM,
    id: 'board-purple',
    name: 'Purple',
    light: '#efefef',
    dark: '#8877b7',
    texture: 'purple'
  },
  {
    ...CHESSCOM,
    id: 'board-red',
    name: 'Red',
    light: '#f0d8bf',
    dark: '#ba5546',
    texture: 'red'
  },
  {
    ...CHESSCOM,
    id: 'board-sand',
    name: 'Sand',
    light: '#e5d3c4',
    dark: '#b8a590',
    texture: 'sand'
  },
  {
    ...CHESSCOM,
    id: 'board-sky',
    name: 'Sky',
    light: '#efefef',
    dark: '#c2d7e2',
    texture: 'sky'
  },
  {
    ...CHESSCOM,
    id: 'board-stone',
    name: 'Stone',
    light: '#c8c3bd',
    dark: '#666463',
    texture: 'stone'
  },
  {
    ...CHESSCOM,
    id: 'board-tournament',
    name: 'Tournament',
    light: '#ebece8',
    dark: '#316549',
    texture: 'tournament'
  },
  {
    ...CHESSCOM,
    id: 'board-walnut',
    name: 'Walnut',
    light: '#c0a684',
    dark: '#835f42',
    texture: 'walnut'
  }
];

/** The green board, which is also Chess.com's default. */
export const DEFAULT_BOARD_THEME_ID = 'board-default';

/**
 * Backdrops from the monthly bot drops: each drop publishes its artwork as
 * `background.png` beside the pieces. Names follow the same drop calendar as
 * `CHESSCOM_COSMETIC_PIECE_THEMES`, so a backdrop and its pieces read alike.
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
  }
];

const BOARD_THEME_IDS = new Set(BOARD_THEMES.map((theme) => theme.id));
const BACKGROUND_IDS = new Set(BOARD_BACKGROUNDS.map((background) => background.id));

/** True for an id that names a board this build knows about. */
export function isBoardThemeId(value: string): boolean {
  return BOARD_THEME_IDS.has(value);
}

/** True for an id that names a backdrop this build knows about. */
export function isBackgroundId(value: string): boolean {
  return BACKGROUND_IDS.has(value);
}

/** Catalog with colours only: no texture or backdrop has downloaded yet. */
export function baseBoardCatalog(): BoardCatalogResponse {
  return {
    themes: BOARD_THEMES.map((theme) => ({ ...theme, textureUrl: null })),
    backgrounds: [],
    status: {
      phase: 'disabled',
      ready: 0,
      total: BOARD_THEMES.filter((theme) => theme.texture !== null).length + BOARD_BACKGROUNDS.length,
      error: null
    }
  };
}
