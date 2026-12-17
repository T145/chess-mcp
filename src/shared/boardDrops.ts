import { CHESSCOM } from './boardProvenance.js';
import type { BoardThemeDefinition } from './boardTypes.js';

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
    name: "Valentine's 2025",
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
