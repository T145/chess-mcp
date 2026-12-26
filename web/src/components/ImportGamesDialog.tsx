import { useEffect, useRef, useState } from 'react';

import type { ChessPlatform, PlatformGamePreview } from '../../../src/shared/protocol';
import type { StoredAccount } from '../lib/account';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import {
  favoriteKey,
  filterImportGames,
  readFavoriteGames,
  saveFavoriteGames,
  type ImportFilter,
  type ImportSort
} from '../lib/importGames';
import { PLATFORMS, platformLabel } from '../lib/platforms';
import { Dialog } from './Dialog';
import { ImportGameRow } from './ImportGameRow';
import { ChevronDownIcon, SearchIcon } from './Icons';

interface ImportGamesDialogProps {
  readonly open: boolean;
  readonly account: StoredAccount | null;
  readonly onClose: () => void;
  /** Open the account dialog when the visitor must sign in or link first. */
  readonly onOpenAccount: () => void;
}

async function fetchCandidates(
  accountId: string,
  platform: ChessPlatform,
  limit: number
): Promise<readonly PlatformGamePreview[]> {
  const result = await api.listPlatformGames(accountId, platform, limit);
  return result.games;
}

/**
 * The import menu: list finished games from a linked platform in the archive
 * style (board preview, time control, players, opening, result, date), with
 * search, filters, favorites and selection, then import everything shown or
 * only the selected games.
 */
export function ImportGamesDialog({
  open,
  account,
  onClose,
  onOpenAccount
}: Readonly<ImportGamesDialogProps>) {
  const [platform, setPlatform] = useState<ChessPlatform | null>(null);
  const [limit, setLimit] = useState(10);
  const [games, setGames] = useState<readonly PlatformGamePreview[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ImportFilter>('all');
  const [sort, setSort] = useState<ImportSort>('latest');
  const [favorites, setFavorites] = useState<ReadonlySet<string>>(() => readFavoriteGames());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const linked = account?.links ?? [];
  const linkedPlatforms = PLATFORMS.filter((entry) =>
    linked.some((link) => link.platform === entry.id)
  );
  const activePlatform =
    platform !== null && linkedPlatforms.some((entry) => entry.id === platform)
      ? platform
      : (linkedPlatforms[0]?.id ?? null);
  const activeLink =
    activePlatform === null
      ? null
      : (linked.find((link) => link.platform === activePlatform) ?? null);
  const linkedUsername = activeLink?.username ?? null;
  const accountImageUrl = account?.imageUrl ?? null;

  const availableCount = games.filter((game) => game.importedGameId === null).length;
  const importedCount = games.length - availableCount;
  const favoriteCount = games.filter((game) =>
    favorites.has(favoriteKey(game.platform, game.id))
  ).length;
  const shown = filterImportGames(games, { filter, sort, query, favorites });
  const availableShown = shown.filter((game) => game.importedGameId === null);
  const allSelected =
    availableShown.length > 0 && availableShown.every((game) => selected.has(game.id));
  const someSelected = availableShown.some((game) => selected.has(game.id));

  // The candidate list comes from the platform API, so it cannot be derived
  // during render; the effect owns its own in-flight flag.
  useEffect(() => {
    if (!open || !account || activePlatform === null) return () => {};
    let active = true;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const candidates = await fetchCandidates(account.id, activePlatform, limit);
        if (!active) return;
        setGames(candidates);
        setSelected(new Set());
      } catch (cause) {
        if (active) setError(errorMessage(cause));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, account, activePlatform, limit]);

  // `indeterminate` is a DOM property, not an attribute, so it needs a ref.
  useEffect(() => {
    const checkbox = selectAllRef.current;
    if (checkbox !== null) checkbox.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected, selectAllRef]);

  /** Re-read the list after an import so entries become "In library". */
  const refresh = async (): Promise<void> => {
    if (!account || activePlatform === null) return;
    setLoading(true);
    setError(null);
    try {
      setGames(await fetchCandidates(account.id, activePlatform, limit));
      setSelected(new Set());
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  };

  const toggle = (id: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleFavorite = (key: string): void => {
    const next = new Set(favorites);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setFavorites(next);
    saveFavoriteGames(next);
  };

  const toggleAll = (): void => {
    setSelected((current) => {
      const next = new Set(current);
      for (const game of availableShown) {
        if (allSelected) next.delete(game.id);
        else next.add(game.id);
      }
      return next;
    });
  };

  const importGames = async (ids: readonly string[], source: string): Promise<void> => {
    if (!account || activePlatform === null || ids.length === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.importGames(account.id, activePlatform, limit, ids);
      const labelText = platformLabel(activePlatform);
      if (result.imported > 0) {
        const noun = result.imported === 1 ? 'game' : 'games';
        const skipped =
          result.skipped > 0 ? ` ${result.skipped} were already saved or unsupported.` : '';
        setNotice(`Imported ${result.imported} ${labelText} ${noun} from ${source}.${skipped}`);
      } else {
        setNotice(
          result.skipped > 0
            ? `No new ${labelText} games: all ${result.skipped} are already saved or unsupported.`
            : `No ${labelText} games were available to import.`
        );
      }
      // Refresh so freshly imported games show their "In library" state.
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const importOne = (game: Readonly<PlatformGamePreview>): void => {
    void importGames([game.id], `${game.white} vs ${game.black}`);
  };

  if (!account) {
    return (
      <Dialog open={open} onClose={onClose} title="Import games" closeButton>
        <p className="text-sm text-muted">
          Sign in to link a Chess.com or Lichess account and import its finished games.
        </p>
        <div className="mt-4 flex justify-end">
          <button type="button" className="btn btn-primary" onClick={onOpenAccount}>
            Sign in
          </button>
        </div>
      </Dialog>
    );
  }

  if (linkedPlatforms.length === 0) {
    return (
      <Dialog open={open} onClose={onClose} title="Import games" closeButton>
        <p className="text-sm text-muted">
          Link a Chess.com or Lichess account to your profile first; the import menu reads that
          account&apos;s public game history.
        </p>
        <div className="mt-4 flex justify-end">
          <button type="button" className="btn btn-primary" onClick={onOpenAccount}>
            Open account settings
          </button>
        </div>
      </Dialog>
    );
  }

  const selectedCount = selected.size;
  const revealOptions = [10, 20, 50];
  const emptyText =
    query.trim().length > 0 ? 'No games match that search.' : 'No games match that filter.';

  return (
    <Dialog open={open} onClose={onClose} title="Import games" closeButton widthClass="max-w-5xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pb-3">
          <div className="flex items-center gap-1">
            {linkedPlatforms.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  activePlatform === entry.id
                    ? 'bg-accent/15 text-ink'
                    : 'text-muted hover:bg-white/5 hover:text-ink'
                }`}
                aria-pressed={activePlatform === entry.id}
                onClick={() => {
                  setPlatform(entry.id);
                  setGames([]);
                  setSelected(new Set());
                  setNotice(null);
                  setFilter('all');
                }}
              >
                {entry.label}
              </button>
            ))}
          </div>

          <label className="relative flex items-center">
            <select
              aria-label="Filter games"
              className="cursor-pointer appearance-none rounded-md bg-transparent py-1 pl-1 pr-6 text-[13px] font-semibold text-ink outline-none transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-accent/70"
              value={filter}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === 'all' ||
                  value === 'available' ||
                  value === 'imported' ||
                  value === 'favorites'
                ) {
                  setFilter(value);
                }
              }}
            >
              <option value="all">All Games ({games.length})</option>
              <option value="available">Not imported ({availableCount})</option>
              <option value="imported">In library ({importedCount})</option>
              <option value="favorites">Favorites ({favoriteCount})</option>
            </select>
            <ChevronDownIcon className="pointer-events-none absolute right-1.5 h-3.5 w-3.5 text-muted" />
          </label>

          <label className="relative flex items-center">
            <select
              aria-label="Sort games"
              className="cursor-pointer appearance-none rounded-md bg-transparent py-1 pl-1 pr-6 text-[13px] font-semibold text-ink outline-none transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-accent/70"
              value={sort}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'latest' || value === 'oldest') setSort(value);
              }}
            >
              <option value="latest">Date: Latest First</option>
              <option value="oldest">Date: Oldest First</option>
            </select>
            <ChevronDownIcon className="pointer-events-none absolute right-1.5 h-3.5 w-3.5 text-muted" />
          </label>

          <div className="ml-auto flex flex-wrap items-center gap-3">
            <label className="relative flex items-center">
              <SearchIcon className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted" />
              <input
                className="input w-44 py-1.5 pl-8 text-xs sm:w-56"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                }}
                placeholder="Search player, opening, or date"
                aria-label="Search platform games"
              />
            </label>
            <label
              className="flex items-center gap-1.5 text-[11px] text-muted"
              title="Select every importable game shown"
            >
              <input
                ref={selectAllRef}
                type="checkbox"
                className="h-4 w-4 shrink-0"
                style={{ accentColor: 'var(--color-accent)' }}
                checked={allSelected}
                disabled={availableShown.length === 0}
                aria-label="Select all shown games"
                onChange={toggleAll}
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-muted">
              Show up to
              <select
                className="input px-1.5 py-0.5 text-[11px]"
                value={limit}
                aria-label="Games to reveal"
                onChange={(event) => {
                  setLimit(Number(event.target.value));
                  setGames([]);
                  setSelected(new Set());
                  setNotice(null);
                }}
              >
                {revealOptions.map((count) => (
                  <option key={count} value={count}>
                    {count} games
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {error && (
          <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-red-200">
            {error}
          </p>
        )}
        {notice && (
          <p className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-ink">
            {notice}
          </p>
        )}

        {loading ? (
          <p className="py-6 text-center text-sm text-muted">
            Reading {platformLabel(activePlatform ?? 'chesscom')} games…
          </p>
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            {games.length === 0 ? 'No finished games were published for this account.' : emptyText}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {shown.map((game) => (
              <ImportGameRow
                key={game.id}
                game={game}
                selected={selected.has(game.id)}
                favorite={favorites.has(favoriteKey(game.platform, game.id))}
                busy={busy}
                linkedUsername={linkedUsername}
                accountImageUrl={accountImageUrl}
                onToggle={toggle}
                onToggleFavorite={toggleFavorite}
                onImport={importOne}
              />
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <span className="text-[11px] text-muted">
            {availableShown.length} importable · {selectedCount} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {selectedCount > 0 && (
              <button
                type="button"
                className="btn btn-ghost px-2.5 py-1.5 text-xs"
                disabled={busy}
                onClick={() => {
                  setSelected(new Set());
                }}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost px-2.5 py-1.5 text-xs"
              disabled={busy}
              onClick={onClose}
            >
              Close
            </button>
            <button
              type="button"
              className="btn btn-secondary px-2.5 py-1.5 text-xs"
              disabled={busy || availableShown.length === 0}
              onClick={() => {
                void importGames(
                  availableShown.map((game) => game.id),
                  'the shown games'
                );
              }}
            >
              Import all shown ({availableShown.length})
            </button>
            <button
              type="button"
              className="btn btn-primary px-2.5 py-1.5 text-xs"
              disabled={busy || selectedCount === 0}
              onClick={() => {
                void importGames([...selected], 'your selection');
              }}
            >
              {busy ? 'Importing…' : `Import selected (${selectedCount})`}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
