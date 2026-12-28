import type { PublicGame } from '../../../../src/shared/protocol';
import { describeStatus, resultLabel, seatLabel } from '../../lib/status';
import { ChevronRightIcon } from '../Icons';

interface GamesTabProps {
  readonly games: readonly PublicGame[];
  /** Saved game currently loaded on the board, highlighted in the list. */
  readonly activeId: string | null;
  readonly onAnalyze: (game: Readonly<PublicGame>) => void;
}

/** Saved games that can be loaded onto the analysis board. */
export function GamesTab({ games, activeId, onAnalyze }: Readonly<GamesTabProps>) {
  const playable = games
    .filter((game) => game.moves.length > 0)
    .toSorted((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
      <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
        Saved games
      </h2>
      {playable.length === 0 ? (
        <p className="text-xs text-muted">
          No saved games with moves yet. Play or import a game, then load it here to analyse it.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {playable.map((game) => (
            <li key={game.id}>
              <button
                type="button"
                aria-pressed={activeId === game.id}
                title="Load this game onto the analysis board"
                className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors hover:bg-white/5 ${
                  activeId === game.id ? 'border-accent/50 bg-accent/10' : 'border-line bg-panel-2'
                }`}
                onClick={() => {
                  onAnalyze(game);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-ink">
                    {seatLabel(game.seats.white)} vs {seatLabel(game.seats.black)}
                  </span>
                  <span className="block truncate text-[10px] text-muted">
                    {game.moves.length} plies · {resultLabel(game) ?? describeStatus(game)}
                  </span>
                </span>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
