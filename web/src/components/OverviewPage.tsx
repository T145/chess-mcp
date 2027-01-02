import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  OverviewColorRecord,
  OverviewResult,
  PlayerOverview
} from '../../../src/shared/overview';
import type { ChessPlatform } from '../../../src/shared/protocol';
import type { StoredAccount } from '../lib/account';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { platformLabel, platformProfileUrl } from '../lib/platforms';
import { ProfileAvatar } from './ProfileAvatar';

interface OverviewPageProps {
  readonly account: StoredAccount | null;
  /** Opens the account dialog so a signed-out or unlinked visitor can fix it. */
  readonly onOpenAccount: () => void;
}

const FORM_STYLES: Readonly<Record<OverviewResult, string>> = {
  W: 'border-accent/50 bg-accent/10 text-accent-strong',
  D: 'border-line bg-panel-2 text-muted',
  L: 'border-danger/40 bg-danger/10 text-red-200'
};

interface FormEntry {
  readonly key: string;
  readonly result: OverviewResult;
}

/** Stable, duplicate-safe keys for a run of W/D/L chips (no list indices). */
function formEntries(form: readonly OverviewResult[]): readonly FormEntry[] {
  const seen: Record<OverviewResult, number> = { W: 0, D: 0, L: 0 };
  return form.map((result) => {
    seen[result] += 1;
    return { key: `${result}-${seen[result]}`, result };
  });
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatDate(millis: number): string {
  return new Date(millis).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

function GatePanel({
  title,
  children,
  actionLabel,
  onAction
}: Readonly<{
  title: string;
  children: string;
  actionLabel: string;
  onAction: () => void;
}>) {
  return (
    <div className="panel p-6">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{children}</p>
      <button type="button" className="btn btn-primary mt-4" onClick={onAction}>
        {actionLabel}
      </button>
    </div>
  );
}

function ColorRecord({ label, record }: Readonly<{ label: string; record: OverviewColorRecord }>) {
  return (
    <div className="rounded-xl border border-line bg-panel-2/50 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 text-sm text-ink">
        {record.wins}W · {record.draws}D · {record.losses}L
        <span className="ml-2 text-[11px] text-muted">{record.winPct}% wins</span>
      </p>
    </div>
  );
}

function Stat({ label, value }: Readonly<{ label: string; value: string | number }>) {
  return (
    <div>
      <p className="text-2xl font-semibold tabular-nums text-ink">{value}</p>
      <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
    </div>
  );
}

function OverviewContent({
  overview
}: Readonly<{
  overview: PlayerOverview;
}>) {
  const form = useMemo(() => formEntries(overview.recentForm), [overview.recentForm]);
  const displayName = overview.name ?? overview.username;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="panel flex items-center gap-3 p-4">
          <ProfileAvatar
            name={displayName}
            imageUrl={overview.avatarUrl}
            className="h-14 w-14 text-lg"
          />
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-ink">{displayName}</h2>
            <p className="text-xs text-muted">
              <a
                href={platformProfileUrl(overview.platform, overview.username)}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-ink underline-offset-2 hover:underline"
              >
                @{overview.username}
              </a>{' '}
              on {platformLabel(overview.platform)}
              {overview.joinedAt === null ? '' : ` · Joined ${formatDate(overview.joinedAt)}`}
            </p>
          </div>
        </section>

        <section className="panel p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Plays like
          </p>
          <h2 className="mt-1 text-xl font-semibold text-ink">{overview.style.label}</h2>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {overview.style.tags.map((tag) => (
              <span key={tag} className="chip">
                {tag}
              </span>
            ))}
          </div>
          <p className="mt-2 text-sm leading-6 text-muted">{overview.style.description}</p>
        </section>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="panel p-4">
          <h2 className="text-sm font-semibold text-ink">Ratings</h2>
          {overview.ratings.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No rated time controls are published yet.</p>
          ) : (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {overview.ratings.map((rating) => (
                <article
                  key={rating.type}
                  className="rounded-xl border border-line bg-panel-2/50 p-3"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                      {capitalize(rating.type)}
                    </span>
                    {rating.best !== null && (
                      <span className="text-[11px] text-muted">best {rating.best}</span>
                    )}
                  </div>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
                    {rating.rating}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    {rating.games} games
                    {rating.wins !== null && rating.draws !== null && rating.losses !== null
                      ? ` · ${rating.wins}W ${rating.draws}D ${rating.losses}L`
                      : ''}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="panel p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">Recent games</h2>
            <span className="chip">{overview.totals.games} games</span>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-3 text-center">
            <Stat label="Wins" value={overview.totals.wins} />
            <Stat label="Draws" value={overview.totals.draws} />
            <Stat label="Losses" value={overview.totals.losses} />
            <Stat label="Win rate" value={`${overview.winPct}%`} />
          </div>
          {form.length > 0 && (
            <div className="mt-3">
              <p className="text-[11px] uppercase tracking-wider text-muted">Recent form</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {form.map((entry) => (
                  <span
                    key={entry.key}
                    className={`chip w-6 justify-center px-0 font-semibold ${FORM_STYLES[entry.result]}`}
                  >
                    {entry.result}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <ColorRecord label="As White" record={overview.resultByColor.white} />
            <ColorRecord label="As Black" record={overview.resultByColor.black} />
          </div>
        </section>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="panel p-4">
          <h2 className="text-sm font-semibold text-ink">Openings</h2>
          {overview.openings.length === 0 ? (
            <p className="mt-2 text-sm text-muted">
              No opening names were published for these games.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {overview.openings.map((opening) => (
                <li key={opening.name} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-ink">{opening.name}</span>
                  <span className="shrink-0 font-mono text-[11px] text-muted">
                    {opening.count} games · {opening.winPct}% wins
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel p-4">
          <h2 className="text-sm font-semibold text-ink">Game shape</h2>
          <p className="mt-2 text-sm text-muted">
            {overview.averageGameLength === null
              ? 'Average game length is not available.'
              : `Average game length: ${overview.averageGameLength} moves.`}
          </p>
          {overview.terminations.length > 0 && (
            <ul className="mt-2 space-y-1">
              {overview.terminations.map((termination) => (
                <li
                  key={termination.label}
                  className="flex items-center justify-between text-xs text-muted"
                >
                  <span>{termination.label}</span>
                  <span className="font-mono">{termination.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

interface OverviewResultState {
  readonly key: string;
  readonly overview: PlayerOverview | null;
  readonly error: string | null;
}

interface OverviewBodyProps {
  readonly signedIn: boolean;
  readonly linkedCount: number;
  readonly loading: boolean;
  readonly error: string | null;
  readonly overview: PlayerOverview | null;
  readonly onOpenAccount: () => void;
  readonly onRetry: () => void;
}

/** The body's states, kept as early returns so the gate logic reads top-down. */
function OverviewBody({
  signedIn,
  linkedCount,
  loading,
  error,
  overview,
  onOpenAccount,
  onRetry
}: OverviewBodyProps) {
  if (!signedIn) {
    return (
      <GatePanel
        title="Sign in to see your overview"
        actionLabel="Sign in"
        onAction={onOpenAccount}
      >
        Your player overview is built from a linked Chess.com or Lichess account. Sign in or create
        a local account from the sidebar, then link a platform account.
      </GatePanel>
    );
  }
  if (linkedCount === 0) {
    return (
      <GatePanel
        title="Link a Chess.com or Lichess account"
        actionLabel="Open account"
        onAction={onOpenAccount}
      >
        Link a Chess.com or Lichess account in your profile to see your player overview. Games you
        have played on the platform are read from its public API; nothing is posted there.
      </GatePanel>
    );
  }
  if (loading) {
    return <p className="panel p-6 text-sm text-muted">Reading your linked account…</p>;
  }
  if (error !== null) {
    return (
      <div className="panel p-6">
        <h2 className="text-lg font-semibold text-ink">The overview could not be loaded</h2>
        <p className="mt-2 text-sm text-danger">{error}</p>
        <button type="button" className="btn btn-secondary mt-4" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  if (overview !== null) return <OverviewContent overview={overview} />;
  return null;
}

/**
 * The Player overview: who a linked Chess.com or Lichess account plays like,
 * with ratings, results, openings, and style. Requires a signed-in account
 * with a linked platform account.
 */
export function OverviewPage({ account, onOpenAccount }: OverviewPageProps) {
  const accountId = account?.id ?? null;
  const links = account?.links ?? [];
  const [platformChoice, setPlatformChoice] = useState<ChessPlatform | null>(null);
  const platform: ChessPlatform | null =
    platformChoice !== null && links.some((link) => link.platform === platformChoice)
      ? platformChoice
      : (links[0]?.platform ?? null);

  const requestKey = accountId !== null && platform !== null ? `${accountId}:${platform}` : null;
  const [result, setResult] = useState<OverviewResultState | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // A response is tagged with the account and platform it was requested for, so
  // a slow answer for a previous account can never replace the current view.
  const load = useCallback(
    async (refresh: boolean): Promise<void> => {
      if (accountId === null || platform === null) return;
      const key = `${accountId}:${platform}`;
      try {
        const { overview: next } = await (refresh
          ? api.getOverview(platform, true)
          : api.getOverview(platform));
        setResult({ key, overview: next, error: null });
      } catch (failure) {
        setResult({ key, overview: null, error: errorMessage(failure) });
      }
    },
    [accountId, platform]
  );

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the overview is fetched from the server
    void load(false);
  }, [load]);

  const refresh = useCallback(async (): Promise<void> => {
    setRefreshing(true);
    try {
      await load(true);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const retry = useCallback((): void => {
    setResult(null);
    void load(false);
  }, [load]);

  const current = result !== null && result.key === requestKey ? result : null;
  const loading = requestKey !== null && current === null;
  const overview = current?.overview ?? null;
  const error = current?.error ?? null;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Player overview</h1>
          <p className="mt-1 text-sm text-muted">
            Who you play like and how you have been performing, read from your linked Chess.com or
            Lichess account.
          </p>
        </div>
        {overview !== null && (
          <div className="flex flex-wrap items-center gap-2">
            {links.length > 1 && (
              <div className="flex rounded-lg border border-line bg-panel-2 p-1">
                {links.map((link) => (
                  <button
                    key={link.platform}
                    type="button"
                    aria-pressed={link.platform === platform}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      link.platform === platform
                        ? 'bg-accent/15 text-ink'
                        : 'text-muted hover:text-ink'
                    }`}
                    onClick={() => {
                      setPlatformChoice(link.platform);
                    }}
                  >
                    {platformLabel(link.platform)}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="btn btn-secondary py-1.5 text-xs"
              disabled={refreshing}
              onClick={() => {
                void refresh();
              }}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        )}
      </header>

      <OverviewBody
        signedIn={account !== null}
        linkedCount={links.length}
        loading={loading}
        error={error}
        overview={overview}
        onOpenAccount={onOpenAccount}
        onRetry={retry}
      />
    </div>
  );
}
