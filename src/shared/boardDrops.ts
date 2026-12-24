import { CHESSCOM } from './boardProvenance.js';
import type { BoardArtwork, BoardThemeDefinition } from './boardTypes.js';

const DROP_ART_BASE = 'https://assets-themes.chess.com/image';

type DropFile = '200.png' | '200.jpg';
type DropArtKind = keyof BoardArtwork;

/** Files each drop folder publishes beside its 200 px board render. */
const DROP_ART_FILES: Readonly<Record<DropArtKind, string>> = {
  preview: 'square_preview.png',
  board3d: '3dboard.jpg',
  coordinates: '3dboardcoordinates.png'
};

function dropArtwork(id: string, kinds: readonly DropArtKind[]): BoardArtwork {
  const artwork: Partial<Record<DropArtKind, string>> = {};
  for (const kind of kinds) artwork[kind] = `${DROP_ART_BASE}/${id}/${DROP_ART_FILES[kind]}`;
  return artwork;
}

function dropBoard(
  id: string,
  name: string,
  light: string,
  dark: string,
  file: DropFile,
  kinds: readonly DropArtKind[]
): BoardThemeDefinition {
  return {
    ...CHESSCOM,
    id: `drop-${id}`,
    name,
    light,
    dark,
    texture: null,
    drop: { id, file },
    art: dropArtwork(id, kinds)
  };
}

/**
 * Boards that ship with a monthly drop, one 1600 px board render each, keyed by
 * the drop catalog id on `assets-themes.chess.com`. The square colours are sampled
 * from the render so a board is presentable before its file arrives, and the domain
 * is the same drop calendar the seasonal piece sets and backdrops follow. Each
 * drop folder also publishes a 2x2 square preview, usually a coordinate overlay,
 * and for a few a 3D board surface render.
 */
export const DROP_BOARDS: readonly BoardThemeDefinition[] = [
  dropBoard('9rdwe', 'February 2024', '#e0e0d0', '#709050', '200.png', [
    'preview',
    'board3d',
    'coordinates'
  ]),
  dropBoard('yz3ye', 'February 2024 II', '#e0e0d0', '#709050', '200.png', [
    'preview',
    'board3d',
    'coordinates'
  ]),
  dropBoard('1onuw', 'April 2024', '#f0f0f0', '#e02050', '200.png', ['preview', 'coordinates']),
  dropBoard('21tlc', 'April 2024 II', '#f0f0f0', '#7090b0', '200.png', ['preview', 'coordinates']),
  dropBoard('9194w', 'April 2024 III', '#f0f0e0', '#e0a020', '200.png', ['preview', 'coordinates']),
  dropBoard('r7xva', 'April 2024 IV', '#f0f0e0', '#f07020', '200.png', ['preview', 'coordinates']),
  dropBoard('roktl', 'April 2024 V', '#f0f0f0', '#20d0b0', '200.png', ['preview', 'coordinates']),
  dropBoard('t82vc', 'April 2024 VI', '#f0f0f0', '#00a0d0', '200.png', ['preview', 'coordinates']),
  dropBoard('tin4a', 'April 2024 VII', '#f0f0f0', '#7060f0', '200.png', ['preview', 'coordinates']),
  dropBoard('ovw63', 'July 2024', '#f0f0e0', '#1060a0', '200.jpg', ['preview', 'coordinates']),
  dropBoard('jz5it', 'August 2024', '#f0f0e0', '#608050', '200.jpg', ['preview', 'coordinates']),
  dropBoard('k3lxf', 'September 2024', '#f0f0e0', '#5060e0', '200.jpg', ['preview', 'coordinates']),
  dropBoard('a8f7g', 'Halloween 2024', '#b0d060', '#509040', '200.jpg', ['preview', 'coordinates']),
  dropBoard('bpt5w', 'Halloween 2024 II', '#d0e0b0', '#d08030', '200.jpg', [
    'preview',
    'coordinates'
  ]),
  dropBoard('t6ty5', 'November 2024', '#f0d0b0', '#e0d0a0', '200.jpg', ['preview', 'coordinates']),
  dropBoard('htanm', "Valentine's 2025", '#f0f0f0', '#f0a0a0', '200.png', []),
  dropBoard('3mabi', 'March 2025', '#f0d090', '#e0c080', '200.jpg', ['preview', 'coordinates']),
  dropBoard('koydd', 'March 2025 II', '#f0f0f0', '#60a070', '200.png', [
    'preview',
    'board3d',
    'coordinates'
  ]),
  dropBoard('4fs27', 'April 2025', '#f0f0f0', '#5090f0', '200.png', [
    'preview',
    'board3d',
    'coordinates'
  ]),
  dropBoard('g715q', 'April 2025 II', '#f0f0f0', '#e090a0', '200.png', [
    'preview',
    'board3d',
    'coordinates'
  ]),
  dropBoard('iga7j', 'April 2025 III', '#f0f0d0', '#709090', '200.png', ['preview', 'coordinates']),
  dropBoard('tcfx9', 'May 2025', '#404040', '#202010', '200.png', ['preview', 'coordinates']),
  dropBoard('tpsyf', 'June 2025', '#b0a080', '#203030', '200.png', []),
  dropBoard('dq9ed', 'July 2025', '#e0e0e0', '#608090', '200.png', ['preview', 'coordinates']),
  dropBoard('kjmqc', 'August 2025', '#f0e0b0', '#f07070', '200.png', ['preview', 'coordinates']),
  dropBoard('tru8a', 'Halloween 2025', '#e0e0d0', '#f07020', '200.png', ['preview', 'coordinates']),
  dropBoard('v41ks', 'November 2025', '#e0d0b0', '#a09070', '200.png', ['preview', 'coordinates']),
  dropBoard('hb1ws', 'Holiday', '#c0e0f0', '#30a0d0', '200.png', ['preview', 'coordinates']),
  dropBoard('my2xa', 'Holiday II', '#d0d0d0', '#807070', '200.png', ['preview', 'coordinates']),
  dropBoard('j8k4t', 'Winter Athletes', '#e0e0e0', '#c0c0c0', '200.png', [
    'preview',
    'coordinates'
  ]),
  dropBoard('jxg6w', 'Winter Athletes II', '#d0e0f0', '#5080b0', '200.png', [
    'preview',
    'coordinates'
  ]),
  dropBoard('e4v0l', 'K-Pop', '#e0e0f0', '#e09080', '200.png', ['preview', 'coordinates']),
  dropBoard('sgkuj', 'The Circus', '#709050', '#608040', '200.png', ['preview', 'coordinates']),
  dropBoard('46oep', 'May 2026', '#e0d0b0', '#b08060', '200.png', ['preview', 'coordinates']),
  dropBoard('9y9wo', 'May 2026 II', '#e0e0e0', '#909080', '200.png', ['preview', 'coordinates']),
  dropBoard('p29qs', 'May 2026 III', '#f0c070', '#b07040', '200.png', ['preview', 'coordinates']),
  dropBoard('shuiq', 'May 2026 IV', '#709050', '#205000', '200.png', [
    'preview',
    'board3d',
    'coordinates'
  ]),
  dropBoard('6m5lc', 'Aliens', '#b0d0d0', '#90c0d0', '200.jpg', [
    'preview',
    'board3d',
    'coordinates'
  ]),
  dropBoard('h0jho', 'Aliens II', '#b0b0f0', '#7060f0', '200.png', ['preview', 'coordinates']),
  dropBoard('m7969', 'The Woods', '#e0d0b0', '#c08050', '200.png', ['preview']),
  dropBoard('nohwo', 'The Odyssey', '#e0f0f0', '#a0d0f0', '200.png', ['preview', 'coordinates']),
  dropBoard('ohdxn', 'Band Class', '#f0e0c0', '#909090', '200.png', ['preview', 'coordinates']),
  dropBoard('bin2s', 'Cryptids', '#b0e070', '#90c050', '200.png', ['preview', 'coordinates']),
  dropBoard('bju81', 'Cryptids II', '#f0f0e0', '#c0a060', '200.png', ['preview', 'coordinates']),
  dropBoard('ud02b', 'Grand Chess Auto', '#f0e0e0', '#4080a0', '200.png', [
    'preview',
    'coordinates'
  ]),
  dropBoard('nudpd', 'Endgame Heroes', '#d0e0c0', '#90a090', '200.png', ['preview', 'coordinates'])
];
