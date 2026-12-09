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
  /** Chess.com board-library texture slug; null for a drop board. */
  readonly texture: string | null;
  /** Set when the board ships with a monthly drop: one 1600 px board render. */
  readonly drop?: { readonly id: string; readonly file: '200.png' | '200.jpg' };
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


/**
 * Boards that ship with a monthly drop, one 1600 px board render each, keyed by
 * the drop catalog id on `assets-themes.chess.com`. The square colours are sampled
 * from the render so a board is presentable before its file arrives, and the domain
 * is the same drop calendar the seasonal piece sets and backdrops follow.
 */
export const DROP_BOARDS: readonly BoardThemeDefinition[] = [
  {
    ...CHESSCOM,
    id: 'drop-9rdwe',
    name: 'February 2024',
    light: '#e0e0d0',
    dark: '#709050',
    texture: null,
    drop: { id: '9rdwe', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-yz3ye',
    name: 'February 2024 II',
    light: '#e0e0d0',
    dark: '#709050',
    texture: null,
    drop: { id: 'yz3ye', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-1onuw',
    name: 'April 2024',
    light: '#f0f0f0',
    dark: '#e02050',
    texture: null,
    drop: { id: '1onuw', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-21tlc',
    name: 'April 2024 II',
    light: '#f0f0f0',
    dark: '#7090b0',
    texture: null,
    drop: { id: '21tlc', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-9194w',
    name: 'April 2024 III',
    light: '#f0f0e0',
    dark: '#e0a020',
    texture: null,
    drop: { id: '9194w', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-r7xva',
    name: 'April 2024 IV',
    light: '#f0f0e0',
    dark: '#f07020',
    texture: null,
    drop: { id: 'r7xva', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-roktl',
    name: 'April 2024 V',
    light: '#f0f0f0',
    dark: '#20d0b0',
    texture: null,
    drop: { id: 'roktl', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-t82vc',
    name: 'April 2024 VI',
    light: '#f0f0f0',
    dark: '#00a0d0',
    texture: null,
    drop: { id: 't82vc', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-tin4a',
    name: 'April 2024 VII',
    light: '#f0f0f0',
    dark: '#7060f0',
    texture: null,
    drop: { id: 'tin4a', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-ovw63',
    name: 'July 2024',
    light: '#f0f0e0',
    dark: '#1060a0',
    texture: null,
    drop: { id: 'ovw63', file: '200.jpg' }
  },
  {
    ...CHESSCOM,
    id: 'drop-jz5it',
    name: 'August 2024',
    light: '#f0f0e0',
    dark: '#608050',
    texture: null,
    drop: { id: 'jz5it', file: '200.jpg' }
  },
  {
    ...CHESSCOM,
    id: 'drop-k3lxf',
    name: 'September 2024',
    light: '#f0f0e0',
    dark: '#5060e0',
    texture: null,
    drop: { id: 'k3lxf', file: '200.jpg' }
  },
  {
    ...CHESSCOM,
    id: 'drop-a8f7g',
    name: 'Halloween 2024',
    light: '#b0d060',
    dark: '#509040',
    texture: null,
    drop: { id: 'a8f7g', file: '200.jpg' }
  },
  {
    ...CHESSCOM,
    id: 'drop-bpt5w',
    name: 'Halloween 2024 II',
    light: '#d0e0b0',
    dark: '#d08030',
    texture: null,
    drop: { id: 'bpt5w', file: '200.jpg' }
  },
  {
    ...CHESSCOM,
    id: 'drop-t6ty5',
    name: 'November 2024',
    light: '#f0d0b0',
    dark: '#e0d0a0',
    texture: null,
    drop: { id: 't6ty5', file: '200.jpg' }
  },
  {
    ...CHESSCOM,
    id: 'drop-htanm',
    name: 'Valentine\'s 2025',
    light: '#f0f0f0',
    dark: '#f0a0a0',
    texture: null,
    drop: { id: 'htanm', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-3mabi',
    name: 'March 2025',
    light: '#f0d090',
    dark: '#e0c080',
    texture: null,
    drop: { id: '3mabi', file: '200.jpg' }
  },
  {
    ...CHESSCOM,
    id: 'drop-koydd',
    name: 'March 2025 II',
    light: '#f0f0f0',
    dark: '#60a070',
    texture: null,
    drop: { id: 'koydd', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-4fs27',
    name: 'April 2025',
    light: '#f0f0f0',
    dark: '#5090f0',
    texture: null,
    drop: { id: '4fs27', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-g715q',
    name: 'April 2025 II',
    light: '#f0f0f0',
    dark: '#e090a0',
    texture: null,
    drop: { id: 'g715q', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-iga7j',
    name: 'April 2025 III',
    light: '#f0f0d0',
    dark: '#709090',
    texture: null,
    drop: { id: 'iga7j', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-tcfx9',
    name: 'May 2025',
    light: '#404040',
    dark: '#202010',
    texture: null,
    drop: { id: 'tcfx9', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-tpsyf',
    name: 'June 2025',
    light: '#b0a080',
    dark: '#203030',
    texture: null,
    drop: { id: 'tpsyf', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-dq9ed',
    name: 'July 2025',
    light: '#e0e0e0',
    dark: '#608090',
    texture: null,
    drop: { id: 'dq9ed', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-kjmqc',
    name: 'August 2025',
    light: '#f0e0b0',
    dark: '#f07070',
    texture: null,
    drop: { id: 'kjmqc', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-tru8a',
    name: 'Halloween 2025',
    light: '#e0e0d0',
    dark: '#f07020',
    texture: null,
    drop: { id: 'tru8a', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-v41ks',
    name: 'November 2025',
    light: '#e0d0b0',
    dark: '#a09070',
    texture: null,
    drop: { id: 'v41ks', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-hb1ws',
    name: 'Holiday',
    light: '#c0e0f0',
    dark: '#30a0d0',
    texture: null,
    drop: { id: 'hb1ws', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-my2xa',
    name: 'Holiday II',
    light: '#d0d0d0',
    dark: '#807070',
    texture: null,
    drop: { id: 'my2xa', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-j8k4t',
    name: 'Winter Athletes',
    light: '#e0e0e0',
    dark: '#c0c0c0',
    texture: null,
    drop: { id: 'j8k4t', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-jxg6w',
    name: 'Winter Athletes II',
    light: '#d0e0f0',
    dark: '#5080b0',
    texture: null,
    drop: { id: 'jxg6w', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-e4v0l',
    name: 'K-Pop',
    light: '#e0e0f0',
    dark: '#e09080',
    texture: null,
    drop: { id: 'e4v0l', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-sgkuj',
    name: 'The Circus',
    light: '#709050',
    dark: '#608040',
    texture: null,
    drop: { id: 'sgkuj', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-46oep',
    name: 'May 2026',
    light: '#e0d0b0',
    dark: '#b08060',
    texture: null,
    drop: { id: '46oep', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-9y9wo',
    name: 'May 2026 II',
    light: '#e0e0e0',
    dark: '#909080',
    texture: null,
    drop: { id: '9y9wo', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-p29qs',
    name: 'May 2026 III',
    light: '#f0c070',
    dark: '#b07040',
    texture: null,
    drop: { id: 'p29qs', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-shuiq',
    name: 'May 2026 IV',
    light: '#709050',
    dark: '#205000',
    texture: null,
    drop: { id: 'shuiq', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-6m5lc',
    name: 'Aliens',
    light: '#b0d0d0',
    dark: '#90c0d0',
    texture: null,
    drop: { id: '6m5lc', file: '200.jpg' }
  },
  {
    ...CHESSCOM,
    id: 'drop-h0jho',
    name: 'Aliens II',
    light: '#b0b0f0',
    dark: '#7060f0',
    texture: null,
    drop: { id: 'h0jho', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-m7969',
    name: 'The Woods',
    light: '#e0d0b0',
    dark: '#c08050',
    texture: null,
    drop: { id: 'm7969', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-nohwo',
    name: 'The Odyssey',
    light: '#e0f0f0',
    dark: '#a0d0f0',
    texture: null,
    drop: { id: 'nohwo', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-ohdxn',
    name: 'Band Class',
    light: '#f0e0c0',
    dark: '#909090',
    texture: null,
    drop: { id: 'ohdxn', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-bin2s',
    name: 'Cryptids',
    light: '#b0e070',
    dark: '#90c050',
    texture: null,
    drop: { id: 'bin2s', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-bju81',
    name: 'Cryptids II',
    light: '#f0f0e0',
    dark: '#c0a060',
    texture: null,
    drop: { id: 'bju81', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-ud02b',
    name: 'Grand Chess Auto',
    light: '#f0e0e0',
    dark: '#4080a0',
    texture: null,
    drop: { id: 'ud02b', file: '200.png' }
  },
  {
    ...CHESSCOM,
    id: 'drop-nudpd',
    name: 'Endgame Heroes',
    light: '#d0e0c0',
    dark: '#90a090',
    texture: null,
    drop: { id: 'nudpd', file: '200.png' }
  }
];

/** Every board the picker offers: the board-library styles, then the drops. */
export const ALL_BOARD_THEMES: readonly BoardThemeDefinition[] = [
  ...BOARD_THEMES,
  ...DROP_BOARDS
];

const BOARD_THEME_IDS = new Set(ALL_BOARD_THEMES.map((theme) => theme.id));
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
    themes: ALL_BOARD_THEMES.map((theme) => ({ ...theme, textureUrl: null })),
    backgrounds: [],
    status: {
      phase: 'disabled',
      ready: 0,
      total: ALL_BOARD_THEMES.length + BOARD_BACKGROUNDS.length,
      error: null
    }
  };
}
