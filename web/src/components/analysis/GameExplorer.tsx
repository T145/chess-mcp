import type { ReactNode } from 'react';

import type {
  ExplorerGame,
  ExplorerPosition,
  ExplorerResponse
} from '../../../../src/shared/explorer';
import type { Color } from '../../../../src/shared/protocol';
import { fenTurn } from '../../lib/analysis';
import { useExplorer } from '../../lib/useExplorer';
import { SanGlyphs } from './SanMoves';

/** A compact white / draw / black percentage bar, with the numbers in its label. */
function WdlBar({
  whitePct,
  drawPct,
  blackPct
}: Readonly<{ whitePct: number; drawPct: number; blackPct: number }>) {
  const label = `White ${whitePct}% · draws ${drawPct}% · Black ${blackPct}%`;
  return (
    <span
      aria-label={label}
      title={label}
      className="flex h-1.5 w-full overflow-hidden rounded-full bg-line"
    >
      <span className="bg-slate-100" style={{ width: `${whitePct}%` }} />
      <span className="bg-slate-500" style={{ width: `${drawPct}%` }} />
      <span className="bg-slate-950" style={{ width: `${blackPct}%` }} />
    </span>
  );
}

function resultLabel(game: Readonly<ExplorerGame>): string {
  if (game.winner === 'white') return '1-0';
  if (game.winner === 'black') return '0-1';
  return '½-½';
}

function playerLabel(name: string, rating: number | null): string {
  return rating === null ? name : `${name} (${rating})`;
}

function gameWhen(game: Readonly<ExplorerGame>): string {
  return game.month ?? (game.year === null ? '' : String(game.year));
}

/** Clickable continuations with games, rating, and W/D/L shares. */
function ExplorerMoveList({
  position,
  turn,
  onPlayUci
}: Readonly<{
  position: Readonly<ExplorerPosition>;
  turn: Color;
  onPlayUci: (uci: string) => void;
}>) {
  return (
    <ul className="space-y-1">
      {position.moves.map((move) => (
        <li key={move.uci}>
          <button
            type="button"
            title={`Play ${move.san}`}
            className="w-full rounded-lg border border-line bg-panel-2 px-2.5 py-1.5 text-left transition-colors hover:border-accent/50 hover:bg-white/5"
            onClick={() => {
              onPlayUci(move.uci);
            }}
          >
            <span className="flex items-baseline gap-2">
              <span className="shrink-0 text-[13px] font-semibold text-ink">
                <SanGlyphs san={move.san} color={turn} />
              </span>
              <span className="ml-auto shrink-0 tabular-nums text-[11px] text-muted">
                {move.games.toLocaleString()} {move.games === 1 ? 'game' : 'games'}
                {move.averageRating === null ? '' : ` · avg ${move.averageRating}`}
              </span>
            </span>
            <span className="mt-1 block">
              <WdlBar whitePct={move.whitePct} drawPct={move.drawPct} blackPct={move.blackPct} />
            </span>
            <span className="mt-1 block tabular-nums text-[10px] text-muted">
              W {move.whitePct}% · D {move.drawPct}% · B {move.blackPct}%
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Notable games that reached the position, newest or most famous first. */
function TopGames({ games }: Readonly<{ games: readonly ExplorerGame[] }>) {
  if (games.length === 0) return null;
  return (
    <div className="mt-2">
      <h3 className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted">
        Notable games
      </h3>
      <ul className="space-y-1">
        {games.map((game) => (
          <li
            key={`${game.id}:${game.uci}`}
            className="flex items-baseline gap-2 rounded-lg border border-line bg-panel-2 px-2.5 py-1.5"
          >
            <span className="min-w-0 flex-1 truncate text-[11px] text-ink">
              {playerLabel(game.whiteName, game.whiteRating)} vs{' '}
              {playerLabel(game.blackName, game.blackRating)}
            </span>
            <span className="shrink-0 tabular-nums text-[11px] font-semibold text-ink">
              {resultLabel(game)}
            </span>
            <span className="shrink-0 tabular-nums text-[10px] text-muted">{gameWhen(game)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MastersSection({
  explorer,
  turn,
  onPlayUci
}: Readonly<{
  explorer: Readonly<ExplorerResponse>;
  turn: Color;
  onPlayUci: (uci: string) => void;
}>) {
  const position = explorer.masters;
  let content: ReactNode;
  if (explorer.error !== null) {
    content = <p className="text-muted">Masters database unavailable: {explorer.error}</p>;
  } else if (position === null || position.moves.length === 0) {
    content = <p className="text-muted">No master games reached this position.</p>;
  } else {
    content = (
      <>
        <p className="mb-1.5 text-[11px] text-muted">
          {position.totalGames.toLocaleString()} games
          {position.opening === null ? '' : ` · ${position.opening.eco} ${position.opening.name}`}
        </p>
        <ExplorerMoveList position={position} turn={turn} onPlayUci={onPlayUci} />
        <TopGames games={position.topGames} />
      </>
    );
  }
  return (
    <section aria-label="Master games">
      <h2 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
        Game explorer · masters
      </h2>
      {content}
    </section>
  );
}

interface GameExplorerProps {
  readonly fen: string;
  readonly onPlayUci: (uci: string) => void;
}

/**
 * Master-database statistics (Lichess) and the same table from the games saved
 * in this app. The previous position stays visible while the next one loads.
 */
export function GameExplorer({ fen, onPlayUci }: Readonly<GameExplorerProps>) {
  const { explorer, loading, error } = useExplorer(fen);
  const turn = fenTurn(fen);

  return (
    <div className="space-y-3">
      {error !== null && <p className="text-[11px] text-danger">{error}</p>}
      {explorer === null &&
        (loading ? (
          <p className="text-muted">Loading the game explorer…</p>
        ) : (
          error === null && <p className="text-muted">No explorer statistics yet.</p>
        ))}

      {explorer !== null && (
        <>
          <MastersSection explorer={explorer} turn={turn} onPlayUci={onPlayUci} />

          <section aria-label="My games">
            <h2 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
              My games
            </h2>
            {explorer.local.moves.length === 0 ? (
              <p className="text-muted">No saved games reached this position.</p>
            ) : (
              <>
                <p className="mb-1.5 text-[11px] text-muted">
                  {explorer.local.totalGames.toLocaleString()} saved{' '}
                  {explorer.local.totalGames === 1 ? 'game' : 'games'}
                </p>
                <ExplorerMoveList position={explorer.local} turn={turn} onPlayUci={onPlayUci} />
              </>
            )}
          </section>

          {loading && <p className="text-[10px] text-muted">Refreshing explorer…</p>}
        </>
      )}
    </div>
  );
}
