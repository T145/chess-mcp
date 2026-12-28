import { Suspense, useState } from 'react';

import type { Color, PublicGame } from '../../../src/shared/protocol';
import type { StoredAccount } from '../lib/account';
import { api } from '../lib/api';
import { BRAND_MARK } from '../lib/brand';
import { errorMessage } from '../lib/errors';
import { lazyPage } from '../lib/lazyPage';
import { mergeGame, useLive } from '../lib/live';
import { getIdentity, getPlayerName, saveIdentity, type PlayerIdentity } from '../lib/player';
import { Link, navigate } from '../lib/router';
import { activeColor, describeStatus, resultLabel, seatKindLabel, seatLabel } from '../lib/status';
import { describeTimeControl } from '../../../src/shared/timeControl';
import { ChevronRightIcon, CrownIcon, HistoryIcon, PlusIcon, SwapIcon } from './Icons';

/** The import dialog is the only lobby surface that draws a board, so it waits. */
const ImportGamesDialog = lazyPage(() =>
  import('./ImportGamesDialog').then((module) => ({ default: module.ImportGamesDialog }))
);

function SeatRow({ game, color }: Readonly<{ game: PublicGame; color: Color }>) {
  const seat = game.seats[color];
  const active = activeColor(game) === color;
  const won = game.status.winner === color;
  return (
    <div className="flex items-center gap-2 text-sm">
      <span
        className={`h-2.5 w-2.5 rounded-full ${
          // The border keeps both swatches exactly 10px wide; an outer ring made
          // the black dot 2px larger and look off-centre next to the white one.
          color === 'white'
            ? 'border border-slate-300 bg-slate-100'
            : 'border border-slate-500 bg-slate-700'
        } ${active ? 'live-dot ring-2 ring-accent/50' : ''}`}
        aria-hidden
      />
      <span className="w-10 text-[10px] font-bold uppercase tracking-wider text-muted">
        {color}
      </span>
      <span
        className={`flex min-w-0 flex-1 items-center gap-1 ${
          seat.kind === 'open' ? 'text-muted' : 'font-medium'
        }`}
      >
        {won && <CrownIcon className="h-3.5 w-3.5 shrink-0 text-yellow-400" />}
        <span className="truncate">{seatLabel(seat)}</span>
      </span>
      <span
        className={`chip ${seat.kind === 'llm' ? 'chip-llm' : seat.kind === 'open' ? 'chip-open' : ''}`}
      >
        {seatKindLabel(seat)}
      </span>
    </div>
  );
}

interface GameCardProps {
  game: PublicGame;
  onJoin: (game: Readonly<PublicGame>, seat: Color) => void;
  onSwap: (game: Readonly<PublicGame>, identity: Readonly<PlayerIdentity>) => void;
  busy: boolean;
}

function GameCard({ game, onJoin, onSwap, busy }: Readonly<GameCardProps>) {
  const openSeats = (['white', 'black'] as const).filter(
    (color) => game.seats[color].kind === 'open'
  );
  const botGame = game.seats.white.kind === 'bot' && game.seats.black.kind === 'bot';
  const finished = game.status.phase !== 'playing';
  const result = resultLabel(game);
  const identity = getIdentity(game.id);
  // Offered only while the game is still untouched, so nobody flips sides mid-game.
  const canSwap = identity !== null && !finished && game.moves.length === 0;

  return (
    <article className="panel fade-up flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] tracking-wide text-muted">{game.id}</span>
        {finished ? (
          <span className="chip">{result ?? 'Finished'}</span>
        ) : (
          <span className="chip chip-llm">{describeStatus(game)}</span>
        )}
      </div>

      <div className="space-y-1.5">
        <SeatRow game={game} color="black" />
        <SeatRow game={game} color="white" />
      </div>

      <div className="flex items-center justify-between border-t border-line pt-2 text-[11px] text-muted">
        <span>
          {game.moves.length} plies
          {game.lastMove ? ` · last ${game.lastMove.san}` : ''}
          {game.clock ? ` · ${describeTimeControl(game.clock)}` : ''}
        </span>
        <span className="shrink-0 text-right">
          {new Date(game.updatedAt).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit'
          })}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {openSeats.map((seat) => (
          <button
            key={seat}
            type="button"
            className="btn btn-secondary flex-1 py-1.5 text-xs"
            disabled={busy}
            onClick={() => {
              onJoin(game, seat);
            }}
          >
            Join {seat}
          </button>
        ))}
        {canSwap && (
          <button
            type="button"
            className="btn btn-ghost py-1.5 text-xs"
            disabled={busy}
            title="Swap seats before the first move"
            onClick={() => {
              onSwap(game, identity);
            }}
          >
            <SwapIcon className="h-3.5 w-3.5" />
            Swap colors
          </button>
        )}
        <Link to={`/game/${game.id}`} className="btn btn-primary flex-1 py-1.5 text-xs">
          {finished ? 'Review' : openSeats.length > 0 || botGame ? 'Watch' : 'Open game'}
          <ChevronRightIcon className="h-3.5 w-3.5" />
        </Link>
      </div>
    </article>
  );
}

const NOOP = (): void => {};

interface GamesProps {
  readonly onNewGame: () => void;
  /** The signed-in account; signed-out visitors can still start a game. */
  readonly account?: StoredAccount | null;
  /** Open the account dialog from the import menu's sign-in/link prompt. */
  readonly onOpenAccount?: () => void;
}

export function Games({ onNewGame, account = null, onOpenAccount = NOOP }: Readonly<GamesProps>) {
  const { games } = useLive();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const sorted = Object.values(games).toSorted((a, b) => b.updatedAt - a.updatedAt);

  const join = async (game: Readonly<PublicGame>, seat: Color): Promise<void> => {
    setPending(game.id);
    setError(null);
    try {
      const result = await api.joinGame(game.id, {
        name: getPlayerName(),
        seat
      });
      saveIdentity(game.id, { seat, token: result.token });
      mergeGame(result.game);
      navigate(`/game/${game.id}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(null);
    }
  };

  const swap = async (
    game: Readonly<PublicGame>,
    identity: Readonly<PlayerIdentity>
  ): Promise<void> => {
    setPending(game.id);
    setError(null);
    try {
      const result = await api.swapSeats(game.id, identity.token);
      saveIdentity(game.id, { seat: result.seat, token: identity.token });
      mergeGame(result.game);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-14 sm:px-6">
      <section className="flex flex-col gap-6 py-10 sm:py-14 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Play chess with <span className="text-accent-strong">any LLM</span>.
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-muted sm:text-base">
            Create a board, then invite an agent over MCP or a second human in the browser. Watch
            LLM-vs-LLM games move by move — everything runs locally.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary h-10 px-4" onClick={onNewGame}>
            <PlusIcon className="h-4 w-4" />
            New game
          </button>
          <button
            type="button"
            className="btn btn-secondary h-10 px-4"
            onClick={() => {
              setImportOpen(true);
            }}
          >
            <HistoryIcon className="h-4 w-4" />
            Import games
          </button>
        </div>
      </section>

      {error && (
        <div className="mb-4 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-red-200">
          {error}
        </div>
      )}

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Games</h2>
          <span className="text-xs text-muted">{sorted.length} total</span>
        </div>

        {sorted.length === 0 ? (
          <div className="panel flex flex-col items-center px-6 py-16 text-center">
            <img src={BRAND_MARK.src} alt="" width={56} height={56} className="mb-3 h-14 w-14" />
            <h3 className="text-lg font-semibold">No games yet</h3>
            <p className="mt-1 max-w-sm text-sm text-muted">
              Create a board as White, Black, or an open hotseat. Then paste the invite prompt into
              your MCP-enabled agent.
            </p>
            <button type="button" className="btn btn-primary mt-5" onClick={onNewGame}>
              <PlusIcon className="h-4 w-4" />
              Create the first game
            </button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {sorted.map((game) => (
              <GameCard
                key={game.id}
                game={game}
                onJoin={(target, seat) => void join(target, seat)}
                onSwap={(target, identity) => void swap(target, identity)}
                busy={pending === game.id}
              />
            ))}
          </div>
        )}
      </section>

      {importOpen && (
        <Suspense fallback={null}>
          <ImportGamesDialog
            open
            account={account}
            onClose={() => {
              setImportOpen(false);
            }}
            onOpenAccount={() => {
              setImportOpen(false);
              onOpenAccount();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
