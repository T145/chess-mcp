import { useCallback, useEffect, useState } from 'react';

import type { ChessPlatform } from '../../../src/shared/protocol';
import type { TrainingPlan, TrainingPriority } from '../../../src/shared/training';
import type { StoredAccount } from '../lib/account';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { platformLabel } from '../lib/platforms';
import { Link } from '../lib/router';
import { AccountGate } from './AccountGate';

interface TrainingPageProps {
  readonly account: StoredAccount | null;
  /** Opens the account dialog so a signed-out or unlinked visitor can fix it. */
  readonly onOpenAccount: () => void;
}

const PRIORITY_STYLES: Readonly<Record<TrainingPriority, string>> = {
  high: 'border-danger/40 bg-danger/10 text-red-200',
  medium: 'border-accent/50 bg-accent/10 text-accent-strong',
  low: 'border-line bg-panel-2 text-muted'
};

interface TrainingResultState {
  readonly key: string;
  readonly plan: TrainingPlan | null;
  readonly error: string | null;
}

function PlanContent({ plan }: Readonly<{ plan: TrainingPlan }>) {
  return (
    <div className="space-y-4">
      <section className="panel p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Your plan</p>
        <h2 className="mt-1 text-lg font-semibold text-ink">
          Focus for @{plan.username} on {platformLabel(plan.platform)}
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted">{plan.summary}</p>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-ink">Focus areas</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {plan.focusAreas.map((focus) => (
            <article key={focus.id} className="panel p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-ink">{focus.title}</h3>
                <span className={`chip ${PRIORITY_STYLES[focus.priority]}`}>
                  {focus.priority} priority
                </span>
              </div>
              <p className="mt-1.5 text-sm leading-6 text-muted">{focus.reason}</p>
              <ul className="mt-3 space-y-2">
                {focus.activities.map((activity) => (
                  <li
                    key={activity.title}
                    className="rounded-xl border border-line bg-panel-2/50 p-3"
                  >
                    <p className="text-sm font-semibold text-ink">{activity.title}</p>
                    <p className="mt-1 text-xs leading-5 text-muted">{activity.description}</p>
                    {activity.href !== undefined && (
                      <Link
                        to={activity.href}
                        className="mt-2 inline-flex text-xs font-semibold text-accent-strong underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
                      >
                        Open {activity.title}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="panel p-4">
          <h2 className="text-sm font-semibold text-ink">Weekly plan</h2>
          <ul className="mt-2 divide-y divide-line/70">
            {plan.weeklyPlan.map((day) => (
              <li key={day.day} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-ink">
                    {day.day}
                    <span className="ml-1.5 text-[11px] font-normal text-muted">{day.focus}</span>
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-muted">{day.activity}</p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-muted">{day.minutes} min</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel p-4">
          <h2 className="text-sm font-semibold text-ink">Milestones</h2>
          <ul className="mt-2 space-y-2.5">
            {plan.milestones.map((milestone) => (
              <li key={milestone.id} className="flex items-start gap-2.5 text-sm">
                <span
                  aria-hidden
                  className="mt-1 inline-block h-3.5 w-3.5 shrink-0 rounded border border-line bg-panel-2"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{milestone.title}</span>
                  <span className="block text-xs text-muted">Target: {milestone.target}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

interface PlanBodyProps {
  readonly loading: boolean;
  readonly error: string | null;
  readonly plan: TrainingPlan | null;
  readonly onRetry: () => void;
}

/** The loading, error, and loaded states of the plan once the gates pass. */
function PlanBody({ loading, error, plan, onRetry }: PlanBodyProps) {
  if (loading) {
    return <p className="panel p-6 text-sm text-muted">Building your training plan…</p>;
  }
  if (error !== null) {
    return (
      <div className="panel p-6">
        <h2 className="text-lg font-semibold text-ink">The training plan could not be loaded</h2>
        <p className="mt-2 text-sm text-danger">{error}</p>
        <button type="button" className="btn btn-secondary mt-4" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  if (plan !== null) return <PlanContent plan={plan} />;
  return null;
}

/**
 * The training plan: a personalized weekly routine built from the linked
 * platform account's recent games, completed local reviews, and puzzle stats.
 */
export function TrainingPage({ account, onOpenAccount }: TrainingPageProps) {
  const accountId = account?.id ?? null;
  const links = account?.links ?? [];
  const [platformChoice, setPlatformChoice] = useState<ChessPlatform | null>(null);
  const platform: ChessPlatform | null =
    platformChoice !== null && links.some((link) => link.platform === platformChoice)
      ? platformChoice
      : (links[0]?.platform ?? null);

  const requestKey = accountId !== null && platform !== null ? `${accountId}:${platform}` : null;
  const [result, setResult] = useState<TrainingResultState | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Responses are tagged with the account and platform they were requested for,
  // so a slow answer for a previous account cannot replace the current view.
  const load = useCallback(
    async (refresh: boolean): Promise<void> => {
      if (accountId === null || platform === null) return;
      const key = `${accountId}:${platform}`;
      try {
        const { plan: next } = await (refresh
          ? api.getTrainingPlan(platform, true)
          : api.getTrainingPlan(platform));
        setResult({ key, plan: next, error: null });
      } catch (failure) {
        setResult({ key, plan: null, error: errorMessage(failure) });
      }
    },
    [accountId, platform]
  );

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the plan is fetched from the server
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
  const plan = current?.plan ?? null;
  const error = current?.error ?? null;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Training plan</h1>
          <p className="mt-1 text-sm text-muted">
            A personalized weekly routine built from your linked account’s recent games, your game
            reviews, and your puzzle stats.
          </p>
        </div>
        {plan !== null && (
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
            <Link to="/overview" className="btn btn-ghost py-1.5 text-xs">
              Player overview
            </Link>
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

      <AccountGate purpose="training" account={account} onOpenAccount={onOpenAccount}>
        <PlanBody loading={loading} error={error} plan={plan} onRetry={retry} />
      </AccountGate>
    </div>
  );
}
