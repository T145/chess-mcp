/** The display state every board reads: chosen squares and chosen backdrop. */
import { useSyncExternalStore } from 'react';

import { api } from './api';

import { DEFAULT_BOARD_THEME_ID, baseBoardCatalog } from '../../../src/shared/boardCatalog';
import { BOARD_THEMES } from '../../../src/shared/boardThemes';
import type { BoardBackgroundEntry, BoardThemeEntry } from '../../../src/shared/boardTypes';
import { isRecord } from '../../../src/shared/guards';

export type { BoardBackgroundEntry, BoardThemeEntry } from '../../../src/shared/boardTypes';

const BOARD_KEY = 'chess-mcp:board-theme';
const BACKGROUND_KEY = 'chess-mcp:board-background';

/** Retired backdrop ids that fold into the theme that owns both artworks. */
const BACKGROUND_ALIASES: Readonly<Record<string, string>> = { 'bg-u3kbo': 'bg-c4wi9' };

function normalizeBackgroundId(value: string | null): string | null {
  return value === null ? null : (BACKGROUND_ALIASES[value] ?? value);
}

/** The built-in board, used until the catalog arrives. */
const defaultBoard =
  BOARD_THEMES.find((theme) => theme.id === DEFAULT_BOARD_THEME_ID) ?? BOARD_THEMES.at(0);
if (!defaultBoard) throw new Error('The board catalog is empty');
const FALLBACK_BOARD: BoardThemeEntry = {
  ...defaultBoard,
  textureUrl: null,
  previewUrl: null,
  board3dUrl: null,
  coordinatesUrl: null
};

interface BoardState {
  themes: readonly BoardThemeEntry[];
  backgrounds: readonly BoardBackgroundEntry[];
  boardThemeId: string;
  backgroundId: string | null;
}

function read(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private browsing can reject writes; the in-memory choice still applies.
  }
}

const fallback = baseBoardCatalog();

let state: BoardState = {
  themes: fallback.themes,
  backgrounds: fallback.backgrounds,
  boardThemeId: read(BOARD_KEY) ?? DEFAULT_BOARD_THEME_ID,
  backgroundId: normalizeBackgroundId(read(BACKGROUND_KEY))
};

let inGame = false;
const listeners = new Set<() => void>();

/**
 * Paint the chosen backdrop behind the whole app. The page shell is transparent,
 * so a fixed layer on `body` shows through the gutters and around the board;
 * `data-backdrop` is what switches the layer on in CSS. A theme with two
 * artworks shows its game artwork while a game, course, or analysis board is
 * open.
 */
function paintBackdrop(): void {
  if (typeof document === 'undefined') return;
  const entry = selectedBackground();
  const url = entry === null ? null : inGame ? (entry.gameUrl ?? entry.url) : entry.url;
  const body = document.body;
  if (url === null) {
    body.style.removeProperty('--app-backdrop');
    delete body.dataset.backdrop;
  } else {
    body.style.setProperty('--app-backdrop', `url("${url}")`);
    body.dataset.backdrop = 'true';
  }
}

function emit(): void {
  paintBackdrop();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function selectedBoard(): BoardThemeEntry {
  return state.themes.find((theme) => theme.id === state.boardThemeId) ?? FALLBACK_BOARD;
}

function selectedBackground(): BoardBackgroundEntry | null {
  if (!state.backgroundId) return null;
  return state.backgrounds.find((entry) => entry.id === state.backgroundId) ?? null;
}

export function useBoardTheme(): BoardThemeEntry {
  return useSyncExternalStore(subscribe, selectedBoard, () => FALLBACK_BOARD);
}

export function useBoardBackground(): BoardBackgroundEntry | null {
  return useSyncExternalStore(subscribe, selectedBackground, () => null);
}

export function useBoardCatalog(): {
  readonly themes: readonly BoardThemeEntry[];
  readonly backgrounds: readonly BoardBackgroundEntry[];
} {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state
  );
}

function isBoardThemeEntry(value: unknown): value is BoardThemeEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.light === 'string' &&
    typeof value.dark === 'string' &&
    (value.textureUrl === null || typeof value.textureUrl === 'string') &&
    (value.previewUrl === null || typeof value.previewUrl === 'string') &&
    (value.board3dUrl === null || typeof value.board3dUrl === 'string') &&
    (value.coordinatesUrl === null || typeof value.coordinatesUrl === 'string')
  );
}

function isBackgroundEntry(value: unknown): value is BoardBackgroundEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.url === 'string' &&
    (value.gameUrl === undefined || typeof value.gameUrl === 'string')
  );
}

function parseCatalog(
  value: unknown
): { themes: BoardThemeEntry[]; backgrounds: BoardBackgroundEntry[] } | null {
  if (!isRecord(value) || !Array.isArray(value.themes)) return null;
  const themes = value.themes.filter(isBoardThemeEntry);
  const backgrounds = Array.isArray(value.backgrounds)
    ? value.backgrounds.filter(isBackgroundEntry)
    : [];
  return themes.length > 0 ? { themes, backgrounds } : null;
}

let pendingLoad: Promise<void> | null = null;

/** Refresh the board catalog; colours land immediately, textures as they arrive. */
export function loadBoardCatalog(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (pendingLoad) return pendingLoad;

  pendingLoad = (async () => {
    try {
      const catalog = parseCatalog(await api.getBoards());
      if (!catalog) return;
      const changed =
        catalog.themes.length !== state.themes.length ||
        catalog.backgrounds.length !== state.backgrounds.length ||
        catalog.themes.some((theme, index) => {
          const previous = state.themes[index];
          return (
            theme.textureUrl !== previous?.textureUrl ||
            theme.previewUrl !== previous?.previewUrl ||
            theme.board3dUrl !== previous?.board3dUrl ||
            theme.coordinatesUrl !== previous?.coordinatesUrl
          );
        }) ||
        catalog.backgrounds.some(
          (background, index) =>
            background.url !== state.backgrounds[index]?.url ||
            background.gameUrl !== state.backgrounds[index]?.gameUrl
        );
      if (!changed) return;
      state = { ...state, themes: catalog.themes, backgrounds: catalog.backgrounds };
      emit();
    } catch {
      // Keep the colour-only fallback when the API is unavailable.
    }
  })().finally(() => {
    pendingLoad = null;
  });

  return pendingLoad;
}

export function setBoardTheme(id: string): void {
  if (id === state.boardThemeId || !state.themes.some((theme) => theme.id === id)) return;
  state = { ...state, boardThemeId: id };
  store(BOARD_KEY, id);
  emit();
  void api.updatePreferences({ boardThemeId: id }).catch(() => {});
}

export function setBoardBackground(id: string | null): void {
  if (id === state.backgroundId) return;
  state = { ...state, backgroundId: id };
  store(BACKGROUND_KEY, id);
  emit();
  void api.updatePreferences({ boardBackgroundId: id }).catch(() => {});
}

/** Swap a two-artwork backdrop to its in-game art while a board workspace is open. */
export function setBoardBackgroundInGame(active: boolean): void {
  if (active === inGame) return;
  inGame = active;
  paintBackdrop();
}

/**
 * Adopt the signed-in account's board choices. A saved value wins; when the
 * account has none yet, the local choice is pushed up so it follows the player
 * to another device.
 */
export async function syncBoardWithAccount(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const saved = await api.getPreferences();
    if (saved.boardThemeId) {
      state = { ...state, boardThemeId: saved.boardThemeId };
      store(BOARD_KEY, saved.boardThemeId);
    } else {
      await api.updatePreferences({ boardThemeId: state.boardThemeId });
    }
    const savedBackground = normalizeBackgroundId(saved.boardBackgroundId ?? null);
    if (savedBackground !== state.backgroundId) {
      state = { ...state, backgroundId: savedBackground };
      store(BACKGROUND_KEY, savedBackground);
    }
    emit();
  } catch {
    // Signed out or offline; the local choice stands.
  }
}

if (typeof window !== 'undefined') {
  paintBackdrop();
  void loadBoardCatalog();
}
