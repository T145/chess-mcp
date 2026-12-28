import { useEffect, useId, useRef } from 'react';

import type { AnalysisMove, PreviewHandlers } from '../../lib/analysis';
import { SanGlyphs } from './SanMoves';

interface MoveCellProps {
  readonly move: AnalysisMove | null;
  readonly ply: number;
  readonly selected: boolean;
  readonly onSelect: (ply: number) => void;
  /** Key prefix so this cell's hover preview is unique on the page. */
  readonly idPrefix: string;
  readonly preview?: PreviewHandlers;
}

function MoveCell({ move, ply, selected, onSelect, idPrefix, preview }: Readonly<MoveCellProps>) {
  if (!move) return <span />;
  const previewId = `${idPrefix}:${ply}`;
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={move.san}
      title={`Show the position after ${move.san}`}
      className={`-mx-1 flex min-w-0 items-center rounded px-1 text-left transition-colors hover:bg-white/10 ${
        selected ? 'bg-accent/15' : ''
      }`}
      onMouseEnter={
        preview
          ? (event) => {
              preview.show(
                previewId,
                { fen: move.fen, lastMove: move },
                { x: event.clientX, y: event.clientY }
              );
            }
          : undefined
      }
      onMouseLeave={
        preview
          ? () => {
              preview.hide(previewId);
            }
          : undefined
      }
      onClick={() => {
        onSelect(ply);
      }}
    >
      <span className={selected ? 'font-semibold text-accent-strong' : 'text-ink'}>
        <SanGlyphs san={move.san} color={move.color} />
      </span>
    </button>
  );
}

interface AnalysisMovesProps {
  readonly moves: readonly AnalysisMove[];
  /** 1-based ply of the selected move, 0 for the start position. */
  readonly selectedPly: number;
  readonly onSelectPly: (ply: number) => void;
  /** Hover previews of the position after each move. */
  readonly preview?: PreviewHandlers;
}

/** The line played on the analysis board; click any move to step back to it. */
export function AnalysisMoves({
  moves,
  selectedPly,
  onSelectPly,
  preview
}: Readonly<AnalysisMovesProps>) {
  const listRef = useRef<HTMLDivElement>(null);
  const idPrefix = useId();

  useEffect(() => {
    const list = listRef.current;
    if (!list || moves.length === 0) return;
    list.scrollTop = list.scrollHeight;
  }, [moves.length]);

  const rows: Array<{
    readonly number: number;
    readonly white: AnalysisMove | null;
    readonly black: AnalysisMove | null;
  }> = [];
  for (let index = 0; index < moves.length; index += 2) {
    rows.push({
      number: index / 2 + 1,
      white: moves[index] ?? null,
      black: moves[index + 1] ?? null
    });
  }

  return (
    <div
      ref={listRef}
      className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 py-1 font-mono text-[13px]"
    >
      {rows.length === 0 ? (
        <p className="px-2 py-6 text-center font-sans text-xs text-muted">
          Play a move on the board to start analysing.
        </p>
      ) : (
        rows.map((row, rowIndex) => (
          <div
            key={row.number}
            className={`grid grid-cols-[2.2rem_1fr_1fr] items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-white/5 ${
              rowIndex === rows.length - 1 ? 'bg-white/6' : ''
            }`}
          >
            <span className="text-muted">{row.number}.</span>
            <MoveCell
              move={row.white}
              ply={rowIndex * 2 + 1}
              selected={selectedPly === rowIndex * 2 + 1}
              onSelect={onSelectPly}
              idPrefix={idPrefix}
              {...(preview ? { preview } : {})}
            />
            <MoveCell
              move={row.black}
              ply={rowIndex * 2 + 2}
              selected={selectedPly === rowIndex * 2 + 2}
              onSelect={onSelectPly}
              idPrefix={idPrefix}
              {...(preview ? { preview } : {})}
            />
          </div>
        ))
      )}
    </div>
  );
}
