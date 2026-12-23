import { useSyncExternalStore } from 'react';

import { api } from './api';

import { isRecord } from '../../../src/shared/guards';
import {
  BUILTIN_PIECE_THEME as BUILTIN_PIECE_THEME_SOURCE,
  basePieceThemeCatalog,
  pieceCode,
  pieceThemeEntry,
  pieceThemeFamilies,
  type BuiltinPieceThemeEntry,
  type PieceColor,
  type PieceKind,
  type PieceThemeCatalogEntry,
  type PieceThemeFamily
} from '../../../src/shared/pieceThemes';

export { pieceThemeFamilies, type PieceThemeFamily };

export type {
  PieceCode,
  PieceColor,
  PieceKind,
  PieceThemeCatalogEntry
} from '../../../src/shared/pieceThemes';

export type PieceTheme = PieceThemeCatalogEntry;
type AssetPieceTheme = Exclude<PieceThemeCatalogEntry, { kind: 'builtin' }>;
export type ReadonlyPieceTheme = Readonly<BuiltinPieceThemeEntry> | Readonly<AssetPieceTheme>;

const builtinEntry = pieceThemeEntry(BUILTIN_PIECE_THEME_SOURCE);
if (builtinEntry.kind !== 'builtin') throw new Error('Built-in piece theme metadata is invalid');

export const BUILTIN_PIECE_THEME: BuiltinPieceThemeEntry = builtinEntry;
export const pieceKey = pieceCode;

const STORAGE_KEY = 'chess-mcp:piece-theme';
const DEFAULT_PIECE_THEME_ID = BUILTIN_PIECE_THEME.id;

function sortThemes(themes: readonly PieceThemeCatalogEntry[]): PieceThemeCatalogEntry[] {
  const builtin =
    themes.find((theme) => theme.id === DEFAULT_PIECE_THEME_ID) ?? BUILTIN_PIECE_THEME;
  const rest = themes
    .filter((theme) => theme.id !== DEFAULT_PIECE_THEME_ID)
    .toSorted((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }));
  return [builtin, ...rest];
}

const FALLBACK_THEMES = sortThemes(basePieceThemeCatalog().themes);

function readStoredId(): string {
  if (typeof window === 'undefined') return DEFAULT_PIECE_THEME_ID;
  try {
    return window.localStorage.getItem(STORAGE_KEY)?.trim() ?? DEFAULT_PIECE_THEME_ID;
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
    state.themes[0] ??
    BUILTIN_PIECE_THEME
  );
}

function getFallbackSnapshot(): readonly PieceThemeCatalogEntry[] {
  return FALLBACK_THEMES;
}

function getFallbackSelectedSnapshot(): PieceThemeCatalogEntry {
  return BUILTIN_PIECE_THEME;
}

export function usePieceThemes(): readonly PieceThemeCatalogEntry[] {
  return useSyncExternalStore(subscribe, getPieceThemesSnapshot, getFallbackSnapshot);
}

export function usePieceTheme(): PieceThemeCatalogEntry {
  return useSyncExternalStore(subscribe, getSelectedSnapshot, getFallbackSelectedSnapshot);
}

export function isBuiltinPieceTheme(
  theme: ReadonlyPieceTheme
): theme is Readonly<BuiltinPieceThemeEntry> {
  return theme.kind === 'builtin';
}

/** Build the static URL for one piece in a runtime theme. */
export function pieceUrl(
  theme: Readonly<AssetPieceTheme>,
  color: PieceColor,
  kind: PieceKind
): string {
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
  if (kind === 'builtin') return { ...metadata, kind };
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
  const parsed = value.themes
    .map(parseTheme)
    .filter((theme): theme is PieceThemeCatalogEntry => theme !== null);
  if (parsed.length === 0) return [];
  const hasBuiltin = parsed.some((theme) => theme.id === DEFAULT_PIECE_THEME_ID);
  return hasBuiltin ? parsed : [BUILTIN_PIECE_THEME, ...parsed];
}

let pendingLoad: Promise<void> | null = null;

/**
 * Refresh the catalog from the server. The first paint uses only the built-in
 * theme; runtime sets appear as their files become available.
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
  if (id === state.selectedId || !state.themes.some((theme) => theme.id === id)) return;
  applyThemeId(id);
  void saveThemePreference(id);
}

function storeThemeId(id: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private browsing can reject writes; the in-memory choice still applies.
  }
}

function applyThemeId(id: string): void {
  if (id === state.selectedId) return;
  state = { ...state, selectedId: id };
  storeThemeId(id);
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
    const selectedId = event.newValue?.trim() ?? DEFAULT_PIECE_THEME_ID;
    if (selectedId === state.selectedId) return;
    state = { ...state, selectedId };
    emit();
  });

  void loadPieceThemeCatalog();
}
