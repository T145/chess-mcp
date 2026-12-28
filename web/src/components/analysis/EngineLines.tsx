import { useMemo, useState } from 'react';

import type { AnalysisLine, PositionAnalysis } from '../../../../src/shared/analysis';
import { analysisLineCp } from '../../../../src/shared/analysis';
import { formatEval } from '../../../../src/shared/eval';
import type { MoveQuality } from '../../../../src/shared/protocol';
import { variationTokens, type PreviewHandlers, type SanMoveToken } from '../../lib/analysis';
import { classificationSentence, type MoveClassification } from '../../lib/classification';
import { ChevronDownIcon, SearchIcon } from '../Icons';
import { MoveBadge } from '../MoveBadge';
import { SanMoves } from './SanMoves';

/** Evaluation chip: White-favoured scores read light, Black-favoured dark. */
function EvalPill({ cp }: Readonly<{ cp: number | null }>) {
  const whiteFavoured = cp !== null && cp >= 0;
  return (
    <span
      className={`w-12 shrink-0 rounded-md px-1.5 py-0.5 text-center font-mono text-[11px] font-bold ${
        whiteFavoured ? 'bg-slate-100 text-slate-900' : 'bg-panel-2 text-ink'
      }`}
    >
      {cp === null ? '—' : formatEval(cp)}
    </span>
  );
}

interface EngineLineRowProps {
  readonly fen: string;
  readonly line: Readonly<AnalysisLine>;
  /** Side to move in `fen`; the engine scored the line for this side. */
  readonly turn: PositionAnalysis['turn'];
  readonly startPly: number;
  readonly preview?: PreviewHandlers;
}

/** One MultiPV line: eval badge, the variation, and a toggle for the full line. */
function EngineLineRow({ fen, line, turn, startPly, preview }: Readonly<EngineLineRowProps>) {
  const [expanded, setExpanded] = useState(false);
  const tokens = useMemo(() => variationTokens(fen, line.pv), [fen, line.pv]);
  const cp = analysisLineCp(line, turn);

  return (
    <button
      type="button"
      aria-expanded={expanded}
      title={expanded ? 'Collapse this line' : 'Show the full line'}
      className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-white/5"
      onClick={() => {
        setExpanded((open) => !open);
      }}
    >
      <EvalPill cp={cp} />
      {/* `relative` anchors the hidden piece letters inside this clipping span,
          so a long line never widens the page. */}
      <span className={`relative min-w-0 flex-1 text-ink ${expanded ? '' : 'truncate'}`}>
        <SanMoves moves={tokens} startPly={startPly} {...(preview ? { preview } : {})} />
      </span>
      <ChevronDownIcon
        className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`}
      />
    </button>
  );
}

interface SummaryLine {
  readonly badge: MoveQuality;
  readonly text: string;
  readonly moves: readonly SanMoveToken[];
  readonly movesStart: number;
}

/** The summary line: the classified move when known, otherwise the best move. */
function summaryFor(
  classification: MoveClassification | null,
  bestTokens: readonly SanMoveToken[],
  startPly: number,
  bestBookMove: boolean
): SummaryLine | null {
  if (classification !== null) {
    return {
      badge: classification.quality,
      text: classificationSentence(classification.san, classification.quality),
      moves: bestTokens,
      movesStart: startPly
    };
  }
  const bestSan = bestTokens[0]?.san ?? null;
  if (bestSan === null) return null;
  const quality: MoveQuality = bestBookMove ? 'book' : 'best';
  return {
    badge: quality,
    text: classificationSentence(bestSan, quality),
    moves: bestTokens.slice(1),
    movesStart: startPly + 1
  };
}

interface EngineLinesProps {
  readonly analysis: Readonly<PositionAnalysis>;
  /** Plies played before this position, to number each variation. */
  readonly startPly: number;
  /** Verdict for the move that reached this position, when one is known. */
  readonly classification?: MoveClassification | null;
  /** True when the engine's suggested best move follows opening theory. */
  readonly bestBookMove?: boolean;
  readonly preview?: PreviewHandlers;
  /** Switch to the opening explorer from the summary's search button. */
  readonly onExplore?: () => void;
}

/**
 * The summary line followed by the engine's MultiPV lines. The summary names
 * the classified move that reached this position ("d4 is a book move") with the
 * engine's continuation; before any move it suggests the best move instead.
 * Each line shows its white-POV evaluation and its principal variation.
 */
export function EngineLines({
  analysis,
  startPly,
  classification = null,
  bestBookMove = false,
  preview,
  onExplore
}: Readonly<EngineLinesProps>) {
  const best = analysis.lines[0] ?? null;
  const bestTokens = useMemo(
    () => (best ? variationTokens(analysis.fen, best.pv) : []),
    [analysis.fen, best]
  );
  const bestCp = best ? analysisLineCp(best, analysis.turn) : null;
  const summary = summaryFor(classification, bestTokens, startPly, bestBookMove);

  return (
    <div className="shrink-0" data-testid="engine-lines">
      {/* The best-line summary is the hero row: roomier vertical padding than
          the engine lines below, matching the reference board's spacing. */}
      <div className="flex items-center gap-2 border-b border-line px-3 py-5">
        <EvalPill cp={bestCp} />
        {/* `relative` keeps the hidden piece letters inside this clipping box. */}
        <p className="relative min-w-0 flex-1 truncate text-xs text-muted">
          {summary !== null && (
            <>
              <MoveBadge quality={summary.badge} size={16} className="mr-1.5 align-[-3px]" />
              <span className="font-semibold text-ink">{summary.text}</span>
              {summary.moves.length > 0 && (
                <>
                  {' '}
                  <SanMoves
                    moves={summary.moves}
                    startPly={summary.movesStart}
                    {...(preview ? { preview } : {})}
                  />
                </>
              )}
            </>
          )}
        </p>
        {onExplore && (
          <button
            type="button"
            className="shrink-0 rounded-md p-1 text-muted transition-colors hover:bg-white/10 hover:text-ink"
            onClick={onExplore}
            aria-label="Explore this position"
            title="Explore this position"
          >
            <SearchIcon className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="divide-y divide-line/70 py-1.5">
        {analysis.lines.map((line) => (
          <EngineLineRow
            key={line.multipv}
            fen={analysis.fen}
            line={line}
            turn={analysis.turn}
            startPly={startPly}
            {...(preview ? { preview } : {})}
          />
        ))}
      </div>
    </div>
  );
}
