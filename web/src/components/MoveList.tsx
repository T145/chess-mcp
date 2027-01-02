import { useEffect, useRef } from 'react';

import { formatClockTime, formatMoveDuration } from '../../../src/shared/timeControl';
import type {
  MoveQuality,
  MoveRecord,
  PublicGame,
  TimeControlCategory
} from '../../../src/shared/protocol';
import { moveDurations } from '../lib/gameView';
import { QUALITY_STYLES } from '../lib/review';
import { movePairs } from '../lib/status';
import { MoveBadge } from './MoveBadge';

interface MoveTiming {
  readonly label: string;
  readonly title: string;
}

interface MoveCellProps {
  move: MoveRecord | null;
  ply: number;
  quality: MoveQuality | undefined;
  selected: boolean;
  timing: MoveTiming | null;
  onSelect: ((ply: number) => void) | undefined;
}

function MoveCell({ move, ply, quality, selected, timing, onSelect }: Readonly<MoveCellProps>) {
  if (!move) return <span />;

  const content = (
    <>
      <span className="flex min-w-0 items-center">
        {quality && <MoveBadge quality={quality} size={13} className="mr-1 align-[-2px]" />}
        <span
          className={
            move.note
              ? 'border-b border-dotted border-accent/60 text-ink'
              : selected
                ? 'font-semibold text-accent-strong'
                : 'text-ink'
          }
        >
          {move.san}
        </span>
        {move.note && (
          <span className="ml-0.5 text-accent-strong" aria-hidden>
            •
          </span>
        )}
      </span>
      {timing !== null && (
        <span
          className="ml-auto shrink-0 pl-1 text-[10px] tabular-nums text-muted"
          title={timing.title}
        >
          {timing.label}
        </span>
      )}
    </>
  );

  const label = `${move.san}${quality ? ` (${QUALITY_STYLES[quality].label})` : ''}`;

  if (!onSelect) {
    return (
      <span
        className="flex cursor-help items-center"
        title={move.note}
        aria-label={move.note ? `${label}: ${move.note}` : label}
      >
        {content}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={`-mx-1 flex items-center rounded px-1 text-left transition-colors hover:bg-white/10 ${
        selected ? 'bg-accent/15' : ''
      }`}
      title={move.note}
      aria-label={move.note ? `${label}: ${move.note}` : label}
      onClick={() => {
        onSelect(ply);
      }}
    >
      {content}
    </button>
  );
}

/** How long a move took, with the clock it left, when both are recorded. */
function moveTiming(
  move: MoveRecord | null,
  durationMs: number | null,
  category: TimeControlCategory | null
): MoveTiming | null {
  if (move === null || durationMs === null) return null;
  const label = formatMoveDuration(durationMs);
  const clocks = move.clocks;
  const remainingMs =
    clocks === undefined ? null : move.color === 'white' ? clocks.whiteMs : clocks.blackMs;
  const remaining =
    remainingMs === null || category === null ? null : formatClockTime(remainingMs, category);
  return {
    label,
    title: remaining === null ? `Took ${label}` : `Took ${label} · ${remaining} left`
  };
}

interface MoveListProps {
  readonly game: PublicGame;
  /** Move quality keyed by 1-based ply. */
  readonly qualities?: Readonly<Partial<Record<number, MoveQuality>>>;
  readonly selectedPly?: number | null;
  readonly onSelectPly?: (ply: number) => void;
}

export function MoveList({ game, qualities, selectedPly, onSelectPly }: MoveListProps) {
  const rows = movePairs(game.moves, game.initialFen);
  const clockCategory = game.clock?.category ?? null;
  const durations = moveDurations(game);
  const listRef = useRef<HTMLDivElement>(null);
  const hasAgent = game.seats.white.kind === 'llm' || game.seats.black.kind === 'llm';
  // The server withholds move notes until the game is over; say so instead of
  // leaving the dotted annotations a mystery.
  const notesHidden = hasAgent && game.status.phase === 'playing';

  useEffect(() => {
    const list = listRef.current;
    if (!list || game.moves.length === 0) return;
    list.scrollTop = list.scrollHeight;
  }, [game.moves.length]);

  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      {notesHidden && (
        <p className="shrink-0 border-b border-line px-3 py-1.5 text-[11px] leading-4 text-muted">
          Move notes are hidden until the game ends.
        </p>
      )}
      <div
        ref={listRef}
        className="scroll-thin h-56 overflow-y-auto px-2 py-1 font-mono text-[13px] lg:h-auto lg:min-h-0 lg:flex-1"
      >
        {rows.length === 0 ? (
          <p className="px-2 py-6 text-center font-sans text-xs text-muted">No moves yet.</p>
        ) : (
          rows.map((row, index) => (
            <div
              key={row.number}
              className={`grid grid-cols-[2.2rem_1fr_1fr] gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-white/5 ${
                index === rows.length - 1 ? 'bg-white/6' : ''
              }`}
            >
              <span className="text-muted">{row.number}.</span>
              <MoveCell
                move={row.white}
                ply={index * 2 + 1}
                quality={qualities?.[index * 2 + 1]}
                selected={selectedPly === index * 2 + 1}
                timing={moveTiming(row.white, durations[index * 2] ?? null, clockCategory)}
                onSelect={onSelectPly}
              />
              <MoveCell
                move={row.black}
                ply={index * 2 + 2}
                quality={qualities?.[index * 2 + 2]}
                selected={selectedPly === index * 2 + 2}
                timing={moveTiming(row.black, durations[index * 2 + 1] ?? null, clockCategory)}
                onSelect={onSelectPly}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
