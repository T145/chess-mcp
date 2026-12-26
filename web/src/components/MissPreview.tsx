import type { ReactElement } from 'react';

import { formatEval, isWinningMate } from '../../../src/shared/eval';
import type { MoveReview, PublicGame } from '../../../src/shared/protocol';
import { fenAtPly } from '../lib/gameView';
import { bestLineRows } from '../lib/review';
import { MoveBadge } from './MoveBadge';

/** One-line explanation of what a missed opportunity would have won. */
function missReason(move: Readonly<MoveReview>): string {
  const beforeForMover = move.color === 'white' ? move.evalBeforeCp : -move.evalBeforeCp;
  if (isWinningMate(beforeForMover)) return 'A forced mate was available.';
  if (move.winBefore >= 80) return 'A winning advantage was available.';
  return 'The engine preferred a different continuation.';
}

interface MissPreviewProps {
  readonly game: PublicGame;
  readonly move: MoveReview;
  readonly className?: string;
  /** 1-based step in the variation currently shown on the board, if any. */
  readonly selectedStep?: number | null;
  /** Walk the board to a variation move; selecting the current step exits. */
  readonly onSelectStep?: (step: number) => void;
}

/**
 * The engine's preferred continuation from a missed position. Shown beneath the
 * selected miss in both the Moves and Review tabs, so the verdict explains what
 * the player should have played instead of only naming the mistake. Each move
 * is selectable and walks the board through the line.
 */
export function MissPreview({
  game,
  move,
  className = '',
  selectedStep = null,
  onSelectStep
}: Readonly<MissPreviewProps>) {
  const rows = bestLineRows(fenAtPly(game, move.ply - 1), move.pv, move.ply);
  const best = move.bestMoveSan ?? move.bestMoveUci ?? 'another move';

  const renderCell = (
    cell: (typeof rows)[number]['white'],
    placeholder: string | null
  ): ReactElement => {
    if (!cell) return <span className="text-muted">{placeholder ?? ''}</span>;
    const selected = selectedStep === cell.step;
    return (
      <button
        type="button"
        className={`rounded px-0.5 text-left transition-colors ${
          selected ? 'bg-accent/20 font-semibold text-accent-strong' : 'text-ink hover:bg-white/10'
        }`}
        aria-pressed={selected}
        title={`Show the board after ${cell.san}`}
        onClick={() => {
          onSelectStep?.(cell.step);
        }}
      >
        {cell.san}
      </button>
    );
  };

  return (
    <div className={`border-l-2 border-[#ff7769]/70 bg-panel-2/50 py-1 pl-2 ${className}`}>
      <div className="flex items-center gap-1 text-[11px]">
        <MoveBadge quality="miss" size={12} />
        <span className="font-semibold text-[#ff7769]">{move.san} was a miss</span>
        {selectedStep !== null && (
          <span className="ml-auto rounded bg-accent/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent-strong">
            Preview
          </span>
        )}
      </div>
      <p className="mt-0.5 text-[10px] leading-4 text-muted">
        {missReason(move)} The engine preferred{' '}
        <span className="font-semibold text-ink">{best}</span> ({formatEval(move.evalBeforeCp)} →{' '}
        {formatEval(move.evalAfterCp)}).
      </p>
      {rows.length > 0 && (
        <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-muted">
          {rows.map((row) => (
            <div key={row.number} className="grid grid-cols-[2rem_1fr_1fr] gap-1">
              <span>{row.number}.</span>
              {renderCell(row.white, '...')}
              {renderCell(row.black, null)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
