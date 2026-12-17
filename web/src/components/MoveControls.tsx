import type { BoardMode } from '../lib/boardMode';
import { ChevronRightIcon, SkipBackIcon, SkipForwardIcon } from './Icons';

interface MoveControlsProps {
  readonly total: number;
  readonly mode: BoardMode;
  readonly onSelectPly: (ply: number | null) => void;
  /** Leave preview (`null`) when stepping past either end of the line. */
  readonly onPreviewStep?: (step: number | null) => void;
}

/** Review navigation shown below the move list, like a game viewer toolbar. */
export function MoveControls({
  total,
  mode,
  onSelectPly,
  onPreviewStep
}: Readonly<MoveControlsProps>) {
  const previewing = mode.kind === 'preview';
  const selectedPly =
    mode.kind === 'preview' ? mode.miss.ply : mode.kind === 'review' ? mode.ply : null;
  const at = previewing ? mode.step : (selectedPly ?? total);
  const end = previewing ? mode.line.length : total;
  const atStart = previewing ? false : at <= 0;
  const atEnd = previewing ? false : at >= total;

  const select = (ply: number | null): void => {
    if (previewing) {
      onPreviewStep?.(ply);
      return;
    }
    onSelectPly(ply);
  };

  return (
    <div className="space-y-1">
      <p className="text-center text-[10px] font-semibold uppercase tracking-wider text-muted">
        {previewing
          ? `Preview move ${at} of ${end}`
          : at === 0
            ? 'Starting position'
            : `Move ${at} of ${total}`}
      </p>
      <div className="flex gap-1.5">
        <button
          type="button"
          className="btn btn-secondary flex-1 py-2"
          onClick={() => {
            select(previewing ? (at <= 1 ? null : 1) : 0);
          }}
          disabled={atStart}
          aria-label="Start of game"
          title="Start of game"
        >
          <SkipBackIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="btn btn-secondary flex-1 py-2"
          onClick={() => {
            select(previewing ? (at <= 1 ? null : at - 1) : Math.max(0, at - 1));
          }}
          disabled={atStart}
          aria-label="Previous move"
          title="Previous move"
        >
          <ChevronRightIcon className="h-4 w-4 rotate-180" />
        </button>
        <button
          type="button"
          className="btn btn-secondary flex-1 py-2"
          onClick={() => {
            select(previewing ? (at >= end ? null : at + 1) : Math.min(total, at + 1));
          }}
          disabled={atEnd}
          aria-label="Next move"
          title="Next move"
        >
          <ChevronRightIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="btn btn-secondary flex-1 py-2"
          onClick={() => {
            select(previewing ? (at >= end ? null : end) : null);
          }}
          disabled={atEnd && selectedPly === null}
          aria-label="End of game"
          title="End of game"
        >
          <SkipForwardIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
