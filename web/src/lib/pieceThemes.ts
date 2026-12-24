import { useSyncExternalStore } from 'react';

import { api } from './api';

import { isRecord } from '../../../src/shared/guards';
import {
  DEFAULT_PIECE_THEME_ID,
  basePieceThemeCatalog,
  canonicalPieceThemeId,
  pieceCode,
  pieceThemeFamilies,
  type PieceColor,
  type PieceKind,
  type PieceThemeCatalogEntry,
  type PieceThemeFamily
} from '../../../src/shared/pieceThemes';

export { DEFAULT_PIECE_THEME_ID, pieceThemeFamilies, type PieceThemeFamily };

export type {
  PieceCode,
  PieceColor,
  PieceKind,
  PieceThemeCatalogEntry
} from '../../../src/shared/pieceThemes';

export type PieceTheme = PieceThemeCatalogEntry;
export type ReadonlyPieceTheme = Readonly<PieceThemeCatalogEntry>;
export const pieceKey = pieceCode;

const STORAGE_KEY = 'chess-mcp:piece-theme';

function sortThemes(themes: readonly PieceThemeCatalogEntry[]): PieceThemeCatalogEntry[] {
  const preferred = themes.find((theme) => theme.id === DEFAULT_PIECE_THEME_ID);
  const rest = themes
    .filter((theme) => theme.id !== DEFAULT_PIECE_THEME_ID)
    .toSorted((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }));
  return preferred === undefined ? rest : [preferred, ...rest];
}

const FALLBACK_THEMES = sortThemes(basePieceThemeCatalog().themes);

function fallbackTheme(): PieceThemeCatalogEntry {
  const [theme] = FALLBACK_THEMES;
  if (theme === undefined) throw new Error('The default piece theme is missing');
  return theme;
}

const FALLBACK_THEME = fallbackTheme();

function readStoredId(): string {
  if (typeof window === 'undefined') return DEFAULT_PIECE_THEME_ID;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)?.trim();
    return stored === undefined || stored === ''
      ? DEFAULT_PIECE_THEME_ID
      : canonicalPieceThemeId(stored);
  } catch {
    return DEFAULT_PIECE_THEME_ID;
  }
}

interface CatalogState {
  themes: readonly PieceThemeCatalogEntry[];
  selectedId: string;
}

let state: CatalogState = {
  themes: FALLBACK_THEMES,
  selectedId: readStoredId()
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getPieceThemesSnapshot(): readonly PieceThemeCatalogEntry[] {
  return state.themes;
}

function getSelectedSnapshot(): PieceThemeCatalogEntry {
  return (
    state.themes.find((theme) => theme.id === state.selectedId) ??
    (state.selectedId === DEFAULT_PIECE_THEME_ID ? FALLBACK_THEME : state.themes[0]) ??
    FALLBACK_THEME
  );
}

function getFallbackSnapshot(): readonly PieceThemeCatalogEntry[] {
  return FALLBACK_THEMES;
}

function getFallbackSelectedSnapshot(): PieceThemeCatalogEntry {
  return FALLBACK_THEME;
}

export function usePieceThemes(): readonly PieceThemeCatalogEntry[] {
  return useSyncExternalStore(subscribe, getPieceThemesSnapshot, getFallbackSnapshot);
}

export function usePieceTheme(): PieceThemeCatalogEntry {
  return useSyncExternalStore(subscribe, getSelectedSnapshot, getFallbackSelectedSnapshot);
}

/** Build the static URL for one piece in a theme. */
export function pieceUrl(theme: ReadonlyPieceTheme, color: PieceColor, kind: PieceKind): string {
  const code = pieceKey(color, kind);
  return `${theme.baseUrl}/${code}.${theme.extension}`;
}

function parseTheme(value: unknown): PieceThemeCatalogEntry | null {
  if (!isRecord(value)) return null;
  const { id, name, author, license, licenseUrl, source, sourceUrl, kind } = value;
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof author !== 'string' ||
    typeof license !== 'string' ||
    typeof licenseUrl !== 'string' ||
    typeof source !== 'string' ||
    typeof sourceUrl !== 'string'
  ) {
    return null;
  }

  const metadata = {
    id,
    name,
    author,
    license,
    licenseUrl,
    source,
    sourceUrl,
    ...(typeof value.variantOf === 'string' ? { variantOf: value.variantOf } : {})
  };
  if (
    (kind === 'open' || kind === 'local') &&
    typeof value.baseUrl === 'string' &&
    (value.extension === 'svg' || value.extension === 'png')
  ) {
    return { ...metadata, kind, baseUrl: value.baseUrl, extension: value.extension };
  }
  return null;
}

function parseCatalog(value: unknown): PieceThemeCatalogEntry[] {
  if (!isRecord(value) || !Array.isArray(value.themes)) return [];
  return value.themes
    .map(parseTheme)
    .filter((theme): theme is PieceThemeCatalogEntry => theme !== null);
}

let pendingLoad: Promise<void> | null = null;

/**
 * Refresh the catalog from the server. The first paint uses the default theme;
 * other sets appear as their files become available.
 */
export function loadPieceThemeCatalog(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (pendingLoad) return pendingLoad;

  pendingLoad = (async () => {
    try {
      const raw: unknown = await api.getPieceThemes();
      const parsed = parseCatalog(raw);
      if (parsed.length === 0) return;

      const themes = sortThemes(parsed);
      const changed =
        themes.length !== state.themes.length ||
        themes.some((theme, index) => theme.id !== state.themes[index]?.id);
      if (!changed) return;

      state = { ...state, themes };
      emit();
    } catch {
      // Keep the fallback catalog when the API is unavailable.
    }
  })().finally(() => {
    pendingLoad = null;
  });

  return pendingLoad;
}

export function setPieceTheme(id: string): void {
  const canonical = canonicalPieceThemeId(id);
  if (canonical === state.selectedId || !state.themes.some((theme) => theme.id === canonical)) {
    return;
  }
  applyThemeId(canonical);
  void saveThemePreference(canonical);
}

function storeThemeId(id: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private browsing can reject writes; the in-memory choice still applies.
  }
}

function applyThemeId(id: string): void {
  const canonical = canonicalPieceThemeId(id);
  if (canonical === state.selectedId) return;
  state = { ...state, selectedId: canonical };
  storeThemeId(canonical);
  emit();
}

async function saveThemePreference(id: string): Promise<void> {
  try {
    await api.updatePreferences({ pieceThemeId: id });
  } catch {
    // Signed out (401) or the server is unavailable; the local choice still applies.
  }
}

/**
 * Align the local piece theme with the signed-in account. A theme saved on the
 * server wins; when the account has none yet, the current local choice is
 * adopted so a fresh account keeps what the player already sees. Signed-out
 * visitors keep the localStorage-only behaviour.
 */
export async function syncPieceThemeWithAccount(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const { pieceThemeId } = await api.getPreferences();
    if (pieceThemeId) {
      applyThemeId(pieceThemeId);
      return;
    }
    await api.updatePreferences({ pieceThemeId: state.selectedId });
  } catch {
    // Signed out or the server is unavailable; keep the local choice.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const stored = event.newValue?.trim();
    const selectedId =
      stored === undefined || stored === ''
        ? DEFAULT_PIECE_THEME_ID
        : canonicalPieceThemeId(stored);
    if (selectedId === state.selectedId) return;
    state = { ...state, selectedId };
    emit();
  });

  void loadPieceThemeCatalog();
}
