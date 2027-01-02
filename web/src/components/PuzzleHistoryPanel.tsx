import type { PuzzleHistoryEntry } from '../../../src/shared/puzzles';
import { formatAttemptTime } from '../lib/puzzleHistory';

interface PuzzleHistoryPanelProps {
  readonly history: readonly PuzzleHistoryEntry[];
  readonly onClear: () => void;
}

function ratingLabel(rating: number | null): string {
  return rating === null ? 'Unrated' : `${rating} rated`;
}

/** The recent-attempts list under the puzzle counters. */
export function PuzzleHistoryPanel({ history, onClear }: PuzzleHistoryPanelProps) {
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
          Recent attempts
        </h2>
        {history.length > 0 && (
          <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" onClick={onClear}>
            Clear history
          </button>
        )}
      </div>
      {history.length === 0 ? (
        <p className="mt-2 text-[11px] leading-5 text-muted">No attempts yet.</p>
      ) : (
        <ul className="scroll-thin mt-2 max-h-56 space-y-1.5 overflow-y-auto">
          {history.slice(0, 10).map((entry) => (
            <li
              key={entry.id}
              className="flex items-start gap-2 rounded-lg border border-line bg-panel-2 px-2 py-1.5 text-[11px]"
            >
              <span className={entry.solved ? 'font-semibold text-accent-strong' : 'text-danger'}>
                {entry.solved ? 'Solved' : 'Missed'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-ink">
                  {ratingLabel(entry.puzzleRating)}
                  {entry.themes.length > 0 ? ` · ${entry.themes.slice(0, 2).join(', ')}` : ''}
                </span>
                <span className="block text-muted">
                  {formatAttemptTime(entry.createdAt)} · {entry.steps}{' '}
                  {entry.steps === 1 ? 'move' : 'moves'} · score {Math.round(entry.score * 100)}%
                  {entry.hints > 0
                    ? ` · ${entry.hints} ${entry.hints === 1 ? 'hint' : 'hints'}`
                    : ''}
                </span>
              </span>
              {entry.ratingDelta !== null && (
                <span
                  className={
                    entry.ratingDelta > 0
                      ? 'text-accent-strong'
                      : entry.ratingDelta < 0
                        ? 'text-danger'
                        : 'text-muted'
                  }
                >
                  {entry.ratingDelta > 0 ? `+${entry.ratingDelta}` : entry.ratingDelta}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
