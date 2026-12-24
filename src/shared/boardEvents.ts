import { CHESSCOM } from './boardProvenance.js';
import type { BoardThemeDefinition } from './boardTypes.js';

/**
 * Boards that ship with a Chess.com event rather than a monthly drop. Each is a
 * named theme folder with one full-board render, e.g. the Trap Door Chess
 * edition's `boards/trap_door/200.png`.
 */
export const EVENT_BOARDS: readonly BoardThemeDefinition[] = [
  {
    ...CHESSCOM,
    id: 'board-beast-games',
    name: 'Beast Games',
    light: '#dedfe2',
    dark: '#2e2e31',
    texture: null,
    image: 'https://assets-themes.chess.com/image/boards/trap_door/200.png',
    art: {
      preview: 'https://assets-themes.chess.com/image/boards/trap_door/square_preview.png'
    }
  }
];
