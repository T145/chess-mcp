import { CHESSCOM } from './boardProvenance.js';
import type { BoardThemeDefinition } from './boardTypes.js';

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
