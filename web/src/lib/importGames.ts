/**
 * Presentation and selection logic for the import games menu: how each
 * candidate is scored, searched, filtered, sorted, and favorited.
 */
import { PLATFORM_LABELS } from '../../../src/shared/platforms';
import type { ChessPlatform, Color, PlatformGamePreview } from '../../../src/shared/protocol';
import { capitalize } from '../../../src/shared/text';

export type ImportFilter = 'all' | 'available' | 'imported' | 'favorites';
export type ImportSort = 'latest' | 'oldest';
export type GameOutcome = 'win' | 'loss' | 'draw';

const FAVORITES_KEY = 'chess-mcp:import-favorites';

/** Stable id for a platform candidate, so favorites survive across platforms. */
export function favoriteKey(platform: ChessPlatform, id: string): string {
  return `${platform}:${id}`;
}

export function timeClassLabel(timeClass: string | null): string {
  const trimmed = timeClass?.trim() ?? '';
  return trimmed.length === 0 ? 'Game' : capitalize(trimmed);
}

export function scoreFor(result: PlatformGamePreview['result'], color: Color): '1' | '0' | '½' {
  if (result === '1/2-1/2') return '½';
  const whiteWon = result === '1-0';
  if (color === 'white') return whiteWon ? '1' : '0';
  return whiteWon ? '0' : '1';
}

export function outcomeFor(result: PlatformGamePreview['result'], color: Color): GameOutcome {
  if (result === '1/2-1/2') return 'draw';
  return scoreFor(result, color) === '1' ? 'win' : 'loss';
}

/**
 * The player whose result badge is shown: the linked account when it holds a
 * seat, otherwise the winner of a decisive game.
 */
export function resultBadgeColor(
  result: PlatformGamePreview['result'],
  userColor: Color | null
): Color | null {
  if (userColor !== null) return userColor;
  if (result === '1-0') return 'white';
  if (result === '0-1') return 'black';
  return null;
}

/** Which seat the linked platform username holds, matched case-insensitively. */
export function playerColorOf(
  game: Readonly<PlatformGamePreview>,
  username: string | null
): Color | null {
  const needle = username?.trim().toLowerCase() ?? '';
  if (needle.length === 0) return null;
  if (game.white.trim().toLowerCase() === needle) return 'white';
  if (game.black.trim().toLowerCase() === needle) return 'black';
  return null;
}

export function formatPlayedAt(playedAt: number | null): string {
  if (playedAt === null) return 'Unknown date';
  return new Date(playedAt).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

export function formatRatingDiff(diff: number): string {
  if (diff > 0) return `+${diff}`;
  if (diff < 0) return `-${Math.abs(diff)}`;
  return '0';
}

export function matchesImportSearch(game: Readonly<PlatformGamePreview>, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return true;
  const haystack = [
    game.white,
    game.black,
    game.result,
    game.timeClass ?? '',
    game.opening ?? '',
    game.termination ?? '',
    PLATFORM_LABELS[game.platform],
    game.whiteRating === null ? '' : String(game.whiteRating),
    game.blackRating === null ? '' : String(game.blackRating),
    formatPlayedAt(game.playedAt)
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

export interface ImportQuery {
  readonly filter: ImportFilter;
  readonly sort: ImportSort;
  readonly query: string;
  readonly favorites: ReadonlySet<string>;
}

function comparePlayedAt(
  left: PlatformGamePreview,
  right: PlatformGamePreview,
  sort: ImportSort
): number {
  if (left.playedAt === null && right.playedAt === null) return 0;
  // Undated games sort after dated ones in either direction.
  if (left.playedAt === null) return 1;
  if (right.playedAt === null) return -1;
  return sort === 'latest' ? right.playedAt - left.playedAt : left.playedAt - right.playedAt;
}

export function filterImportGames(
  games: readonly PlatformGamePreview[],
  options: Readonly<ImportQuery>
): PlatformGamePreview[] {
  const filtered = games.filter((game) => {
    if (options.filter === 'available' && game.importedGameId !== null) return false;
    if (options.filter === 'imported' && game.importedGameId === null) return false;
    if (
      options.filter === 'favorites' &&
      !options.favorites.has(favoriteKey(game.platform, game.id))
    ) {
      return false;
    }
    return matchesImportSearch(game, options.query);
  });
  return filtered.toSorted((left, right) => comparePlayedAt(left, right, options.sort));
}

export function readFavoriteGames(): ReadonlySet<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    const keys = Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : [];
    return new Set(keys);
  } catch {
    return new Set();
  }
}

export function saveFavoriteGames(favorites: ReadonlySet<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favorites]));
  } catch {
    // Private browsing can reject writes; favorites still hold for this session.
  }
}
