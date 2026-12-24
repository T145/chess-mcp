import { BOARD_BACKGROUNDS } from './boardBackgrounds.js';
import { DROP_BOARDS } from './boardDrops.js';
import { EVENT_BOARDS } from './boardEvents.js';
import { BOARD_THEMES } from './boardThemes.js';
import type { BoardCatalogResponse, BoardThemeDefinition } from './boardTypes.js';

/** The green board, which is also Chess.com's default. */
export const DEFAULT_BOARD_THEME_ID = 'board-default';

/** Every board the picker offers: library styles, drops, then event boards. */
export const ALL_BOARD_THEMES: readonly BoardThemeDefinition[] = [
  ...BOARD_THEMES,
  ...DROP_BOARDS,
  ...EVENT_BOARDS
];

const BOARD_ART_COUNT = ALL_BOARD_THEMES.reduce(
  (count, theme) =>
    count +
    (theme.art?.preview === undefined ? 0 : 1) +
    (theme.art?.board3d === undefined ? 0 : 1) +
    (theme.art?.coordinates === undefined ? 0 : 1),
  0
);

const BACKGROUND_IMAGE_COUNT = BOARD_BACKGROUNDS.reduce(
  (count, background) => count + (background.game === undefined ? 1 : 2),
  0
);

/** Every board texture, board artwork and backdrop artwork the service downloads. */
export const BOARD_ASSET_TOTAL = ALL_BOARD_THEMES.length + BOARD_ART_COUNT + BACKGROUND_IMAGE_COUNT;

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
    themes: ALL_BOARD_THEMES.map((theme) =>
      Object.assign({}, theme, {
        textureUrl: null,
        previewUrl: null,
        board3dUrl: null,
        coordinatesUrl: null
      })
    ),
    backgrounds: [],
    status: {
      phase: 'disabled',
      ready: 0,
      total: BOARD_ASSET_TOTAL,
      error: null
    }
  };
}
