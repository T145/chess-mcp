import { useEffect, useState } from 'react';

import type { ChessPlatform, PlatformGamePreview } from '../../../src/shared/protocol';
import type { StoredAccount } from '../lib/account';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { PLATFORMS, platformLabel } from '../lib/platforms';
import { Link } from '../lib/router';
import { Dialog } from './Dialog';
import { MiniBoard } from './MiniBoard';

interface ImportGamesDialogProps {
  readonly open: boolean;
  readonly account: StoredAccount | null;
  readonly onClose: () => void;
  /** Open the account dialog when the visitor must sign in or link first. */
  readonly onOpenAccount: () => void;
}

function formatDate(playedAt: number | null): string {
  if (playedAt === null) return 'Unknown date';
  return new Date(playedAt).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function ratingText(rating: number | null): string {
  return rating === null ? '—' : String(rating);
}

async function fetchCandidates(
  accountId: string,
  platform: ChessPlatform,
  limit: number
): Promise<readonly PlatformGamePreview[]> {
  const result = await api.listPlatformGames(accountId, platform, limit);
  return result.games;
}

function matchesSearch(game: Readonly<PlatformGamePreview>, needle: string): boolean {
  if (needle.length === 0) return true;
  const haystack = [
    game.white,
    game.black,
    game.result,
    game.timeClass ?? '',
    ratingText(game.whiteRating),
    ratingText(game.blackRating),
    formatDate(game.playedAt)
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

interface GameChoiceProps {
  readonly game: PlatformGamePreview;
  readonly selected: boolean;
  readonly onToggle: (id: string) => void;
}

function GameChoice({ game, selected, onToggle }: Readonly<GameChoiceProps>) {
  const importedGameId = game.importedGameId;

  return (
    <article
      className={`panel flex items-stretch gap-3 p-3 transition-shadow ${
        selected ? 'ring-2 ring-accent/70' : ''
      } ${importedGameId ? 'opacity-80' : ''}`}
    >
      <div className="flex w-8 shrink-0 items-center justify-center border-r border-line">
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0"
          style={{ accentColor: 'var(--color-accent)' }}
          checked={selected}
          disabled={importedGameId !== null}
          aria-label={`Select ${game.white} vs ${game.black}`}
          onChange={() => {
            onToggle(game.id);
          }}
        />
      </div>

      <div className="flex min-w-0 flex-1 items-start gap-3">
        <button
          type="button"
          className="shrink-0 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent/70"
          aria-pressed={selected}
          aria-label={`Select board: ${game.white} vs ${game.black}`}
          title={importedGameId ? 'Already in your library' : 'Select this game'}
          disabled={importedGameId !== null}
          onClick={() => {
            onToggle(game.id);
          }}
        >
          <MiniBoard fen={game.fen} className="w-28 sm:w-48" />
        </button>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
            <span className="font-semibold text-ink">{game.result}</span>
            <span>
              {game.timeClass ?? 'game'} · {formatDate(game.playedAt)}
            </span>
          </div>

          <div className="space-y-1 text-xs">
            <div className="flex items-center gap-2">
              <span
                className="h-2 w-2 shrink-0 rounded-full border border-slate-300 bg-slate-100"
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate font-medium">{game.white}</span>
              <span className="shrink-0 text-muted">{ratingText(game.whiteRating)}</span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="h-2 w-2 shrink-0 rounded-full border border-slate-500 bg-slate-700"
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate font-medium">{game.black}</span>
              <span className="shrink-0 text-muted">{ratingText(game.blackRating)}</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
            {game.url ? (
              <a
                href={game.url}
                target="_blank"
                rel="noreferrer"
                className="truncate text-[11px] text-muted underline-offset-2 hover:text-ink hover:underline"
              >
                View on {platformLabel(game.platform)}
              </a>
            ) : (
              <span className="text-[11px] text-muted">{platformLabel(game.platform)}</span>
            )}

            {importedGameId ? (
              <Link to={`/game/${importedGameId}`} className="chip chip-llm shrink-0">
                In library
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * The import menu: list finished games from a linked platform, preview each
 * final position, search and reveal more, then import everything shown or only
 * the selected games.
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
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const linked = account?.links ?? [];
  const linkedPlatforms = PLATFORMS.filter((entry) =>
    linked.some((link) => link.platform === entry.id)
  );
  const activePlatform =
    platform !== null && linkedPlatforms.some((entry) => entry.id === platform)
      ? platform
      : (linkedPlatforms[0]?.id ?? null);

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

  const needle = query.trim().toLowerCase();
  const shown = games.filter((game) => matchesSearch(game, needle));
  const availableShown = shown.filter((game) => game.importedGameId === null);

  const toggle = (id: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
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

  return (
    <Dialog open={open} onClose={onClose} title="Import games" closeButton widthClass="max-w-4xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {linkedPlatforms.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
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
              }}
            >
              {entry.label}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1.5 text-[11px] text-muted">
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

        <input
          className="input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          placeholder="Search player, result, rating, or date"
          aria-label="Search platform games"
        />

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
            {games.length === 0
              ? 'No finished games were published for this account.'
              : 'No games match that search.'}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {shown.map((game) => (
              <GameChoice
                key={game.id}
                game={game}
                selected={selected.has(game.id)}
                onToggle={toggle}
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
