import { useEffect, useId, useRef } from 'react';

import type {
  Color,
  EngineStatus,
  MoveQuality,
  MoveReview,
  PublicGame,
  ReviewState,
  ReviewSummary
} from '../../../src/shared/protocol';
import { MOVE_QUALITIES } from '../../../src/shared/protocol';
import { formatEval, winProbability } from '../../../src/shared/eval';
import { fenAfterPly, lastBookPly } from '../../../src/shared/openings';
import { EVAL_MARKER_COLORS, isEvalMarkerQuality, QUALITY_STYLES } from '../lib/review';
import type { SeatRating } from '../lib/seatRating';
import { MissPreview } from './MissPreview';
import { MoveBadge } from './MoveBadge';
import { OpeningLabel } from './OpeningLabel';

interface ReviewPanelProps {
  game: PublicGame;
  state: ReviewState | null;
  engine: EngineStatus | null;
  busy: boolean;
  /** Rating shown beside each side's label, when the seat has one. */
  ratings: Readonly<Record<Color, SeatRating | null>>;
  selectedPly: number | null;
  selectedPreviewStep: number | null;
  onSelectPreviewStep: (step: number) => void;
  onStart: () => void;
  onRetryInstall: () => void;
  onSelectPly: (ply: number | null) => void;
}

function ProgressBar({ percent, label }: Readonly<{ percent: number; label: string }>) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] text-muted">
        <span>{label}</span>
        <span>{Math.round(percent)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-panel-2">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300"
          style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
        />
      </div>
    </div>
  );
}

function SideLabel({
  color,
  rating,
  className = ''
}: Readonly<{ color: Color; rating: SeatRating | null; className?: string }>) {
  return (
    <span
      className={`flex items-baseline gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted ${className}`}
    >
      <span>{color}</span>
      {rating !== null && (
        <span className="font-semibold tabular-nums tracking-normal" title={rating.title}>
          {rating.value}
        </span>
      )}
    </span>
  );
}

function AccuracyCard({
  color,
  rating,
  value
}: Readonly<{ color: Color; rating: SeatRating | null; value: number }>) {
  return (
    <div className="rounded-lg border border-line bg-panel-2 px-3 py-2">
      <SideLabel color={color} rating={rating} />
      <p className="mt-0.5 font-mono text-xl font-semibold text-ink">{value.toFixed(1)}%</p>
      <p className="text-[10px] text-muted">accuracy</p>
    </div>
  );
}

const GRAPH_WIDTH = 100;
const GRAPH_HEIGHT = 40;
/** Vertical bounds of the plot: 100% White at the top, 0% at the bottom. */
const GRAPH_TOP = 2;
const GRAPH_BOTTOM = 38;
const GRAPH_MIDLINE = (GRAPH_TOP + GRAPH_BOTTOM) / 2;

/** White-POV centipawns to the graph's SVG y-coordinate. */
function graphY(cp: number): number {
  return GRAPH_BOTTOM - (winProbability(cp) / 100) * (GRAPH_BOTTOM - GRAPH_TOP);
}

function EvalGraph({
  review,
  selectedPly,
  onSelectPly
}: Readonly<{
  review: ReviewSummary;
  selectedPly: number | null;
  onSelectPly: (ply: number | null) => void;
}>) {
  // Clip ids must be unique per instance; React's useId contains colons.
  const clipId = useId().replaceAll(/[^a-zA-Z0-9_-]/gu, '');
  const last = review.evalGraph.length - 1;
  const xFor = (index: number): number => (last > 0 ? (index / last) * GRAPH_WIDTH : 0);
  const yFor = (index: number): number => graphY(review.evalGraph[index] ?? 0);
  const points = review.evalGraph
    .map((cp, index) => `${xFor(index).toFixed(2)},${graphY(cp).toFixed(2)}`)
    .join(' ');
  // Closed area between the curve and the 50% line, so the side with the
  // advantage gets its own fill: white above the line, dark below.
  const areaPoints = `0,${GRAPH_MIDLINE} ${points} ${GRAPH_WIDTH},${GRAPH_MIDLINE}`;
  const active = selectedPly ?? last;

  const markers = review.moves.flatMap((move) => {
    if (!isEvalMarkerQuality(move.quality)) return [];
    return [
      {
        ply: move.ply,
        san: move.san,
        quality: move.quality,
        label: QUALITY_STYLES[move.quality].label,
        color: EVAL_MARKER_COLORS[move.quality],
        // Keep the dot's centre inside the rounded frame at the edges.
        left: Math.max(1, Math.min(99, xFor(move.ply))),
        top: (yFor(move.ply) / GRAPH_HEIGHT) * 100
      }
    ];
  });

  const whiteClip = `${clipId}-white`;
  const blackClip = `${clipId}-black`;

  return (
    <button
      type="button"
      className="relative block w-full cursor-crosshair rounded-lg border border-line bg-panel-2 text-left"
      aria-label="Evaluation graph. The top half is White's advantage. Click to jump to a move."
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
        onSelectPly(Math.max(0, Math.min(last, Math.round(ratio * last))));
      }}
    >
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-20 w-full"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={whiteClip}>
            <rect x="0" y="0" width="100" height={GRAPH_MIDLINE} />
          </clipPath>
          <clipPath id={blackClip}>
            <rect x="0" y={GRAPH_MIDLINE} width="100" height={GRAPH_HEIGHT - GRAPH_MIDLINE} />
          </clipPath>
        </defs>
        {/* Tint White's half of the graph so the top clearly reads as White's advantage. */}
        <rect x="0" y="0" width="100" height={GRAPH_MIDLINE} fill="rgba(233, 238, 244, 0.1)" />
        {/* Area between the curve and the midline: white lead above, black lead below. */}
        <polygon
          points={areaPoints}
          fill="rgba(233, 238, 244, 0.28)"
          clipPath={`url(#${whiteClip})`}
        />
        <polygon points={areaPoints} fill="rgba(0, 0, 0, 0.34)" clipPath={`url(#${blackClip})`} />
        <line
          x1="0"
          y1={GRAPH_MIDLINE}
          x2="100"
          y2={GRAPH_MIDLINE}
          stroke="#2a333f"
          strokeWidth="0.6"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points={points}
          fill="none"
          stroke="#98c168"
          strokeWidth="1.4"
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={xFor(active)}
          y1={GRAPH_TOP}
          x2={xFor(active)}
          y2={GRAPH_BOTTOM}
          stroke="rgba(233,238,244,0.35)"
          strokeWidth="0.7"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {markers.map((marker) => {
        const selected = marker.ply === selectedPly;
        const size = selected ? 9 : 6;
        return (
          <span
            key={marker.ply}
            title={`${marker.san} · ${marker.label}`}
            className="absolute rounded-full ring-1 ring-black/50"
            style={{
              left: `${marker.left}%`,
              top: `${marker.top}%`,
              width: size,
              height: size,
              backgroundColor: marker.color,
              transform: 'translate(-50%, -50%)',
              ...(selected ? { boxShadow: '0 0 0 2px rgba(233, 238, 244, 0.8)' } : {})
            }}
          />
        );
      })}
    </button>
  );
}

function QualityCounts({
  review,
  color,
  rating
}: Readonly<{ review: ReviewSummary; color: Color; rating: SeatRating | null }>) {
  const counts = review.counts[color];
  const shown = MOVE_QUALITIES.filter(
    (quality: MoveQuality) => quality !== 'forced' && counts[quality] > 0
  );

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <SideLabel
        color={color}
        rating={rating}
        className={rating === null ? 'w-9 shrink-0' : 'w-20 shrink-0'}
      />
      {shown.length === 0 && <span className="text-[11px] text-muted">No notable moves</span>}
      {shown.map((quality) => {
        const style = QUALITY_STYLES[quality];
        return (
          <span
            key={quality}
            className="flex items-center gap-1 rounded border border-line bg-panel-2 px-1.5 py-0.5 text-[10px] font-semibold"
            title={style.label}
          >
            <MoveBadge quality={quality} size={14} />
            <span className="text-ink">{counts[quality]}</span>
          </span>
        );
      })}
    </div>
  );
}

function ReviewMoveCell({
  move,
  selected,
  onSelect
}: Readonly<{
  move: MoveReview | undefined;
  selected: boolean;
  onSelect: (ply: number) => void;
}>) {
  if (!move) return <span />;

  const style = QUALITY_STYLES[move.quality];
  const best =
    move.bestMoveSan && move.bestMoveSan !== move.san ? ` · best ${move.bestMoveSan}` : '';
  const detail = `${style.label} · ${formatEval(move.evalBeforeCp)} → ${formatEval(move.evalAfterCp)}${best}`;

  return (
    <button
      type="button"
      data-active={selected ? 'true' : undefined}
      title={detail}
      aria-label={`${move.san}, ${detail}`}
      onClick={() => {
        onSelect(move.ply);
      }}
      className={`flex min-w-0 items-center gap-0.5 rounded px-1 py-0.5 text-left font-mono text-xs transition-colors ${
        selected ? 'bg-accent/20' : 'hover:bg-white/5'
      }`}
    >
      <span className="flex w-5 shrink-0 items-center justify-start">
        <MoveBadge quality={move.quality} size={14} />
      </span>
      <span className={selected ? 'font-semibold text-accent-strong' : 'text-ink'}>{move.san}</span>
    </button>
  );
}

/** The complete game, annotated with review labels; click any move to inspect it. */
function ReviewMoveList({
  game,
  review,
  selectedPly,
  selectedPreviewStep,
  onSelectPreviewStep,
  onSelectPly
}: Readonly<{
  game: PublicGame;
  review: ReviewSummary;
  selectedPly: number | null;
  selectedPreviewStep: number | null;
  onSelectPreviewStep: (step: number) => void;
  onSelectPly: (ply: number | null) => void;
}>) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedPly === null) return;
    const active = listRef.current?.querySelector('[data-active="true"]');
    // Start the miss row at the top so the explanation beneath it is visible
    // instead of being scrolled just out of view.
    active?.scrollIntoView({ block: 'start' });
  }, [selectedPly]);

  const rows: Array<{
    number: number;
    white: MoveReview | undefined;
    black: MoveReview | undefined;
  }> = [];
  for (let index = 0; index < review.moves.length; index += 2) {
    rows.push({
      number: index / 2 + 1,
      white: review.moves[index],
      black: review.moves[index + 1]
    });
  }

  return (
    <div
      ref={listRef}
      className="scroll-thin max-h-64 overflow-y-auto rounded-lg border border-line bg-panel-2/60 p-1"
    >
      {rows.map((row) => {
        const miss = [row.white, row.black].find(
          (move) => move?.ply === selectedPly && move.quality === 'miss'
        );
        return (
          <div key={row.number}>
            <div className="grid grid-cols-[2rem_1fr_1fr] items-center gap-1 rounded px-1 py-0.5">
              <span className="text-[11px] text-muted">{row.number}.</span>
              <ReviewMoveCell
                move={row.white}
                selected={row.white?.ply === selectedPly}
                onSelect={onSelectPly}
              />
              <ReviewMoveCell
                move={row.black}
                selected={row.black?.ply === selectedPly}
                onSelect={onSelectPly}
              />
            </div>
            {miss ? (
              <MissPreview
                game={game}
                move={miss}
                className="mt-1"
                selectedStep={selectedPreviewStep}
                onSelectStep={onSelectPreviewStep}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function ReviewPanel({
  game,
  state,
  engine,
  busy,
  ratings,
  selectedPly,
  selectedPreviewStep,
  onSelectPreviewStep,
  onStart,
  onRetryInstall,
  onSelectPly
}: Readonly<ReviewPanelProps>) {
  const review = state?.review ?? null;

  if (review) {
    const bookPlies = review.moves.map((move) => ({
      book: move.quality === 'book',
      opening: move.opening ?? null
    }));
    const bookPly = lastBookPly(bookPlies);
    const openingFen = bookPly === null ? null : fenAfterPly(game.initialFen, game.moves, bookPly);

    return (
      <div className="scroll-thin min-h-0 space-y-3 overflow-y-auto p-3 lg:flex-1">
        <div className="grid grid-cols-2 gap-2">
          <AccuracyCard color="white" rating={ratings.white} value={review.accuracy.white} />
          <AccuracyCard color="black" rating={ratings.black} value={review.accuracy.black} />
        </div>

        <div className="space-y-1.5">
          <QualityCounts review={review} color="white" rating={ratings.white} />
          <QualityCounts review={review} color="black" rating={ratings.black} />
        </div>

        {review.opening && (
          <p className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-[11px] leading-4">
            <OpeningLabel opening={review.opening} fen={openingFen} />
          </p>
        )}

        <EvalGraph review={review} selectedPly={selectedPly} onSelectPly={onSelectPly} />

        <section>
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="text-[11px] font-bold uppercase tracking-wider">Moves</h2>
            <span className="text-[10px] text-muted">{review.moves.length} plies</span>
          </div>
          <ReviewMoveList
            game={game}
            review={review}
            selectedPly={selectedPly}
            selectedPreviewStep={selectedPreviewStep}
            onSelectPreviewStep={onSelectPreviewStep}
            onSelectPly={onSelectPly}
          />
        </section>

        <p className="border-t border-line pt-2 text-[10px] text-muted">
          {review.engineName} · depth {review.depth} · {game.id} ·{' '}
          {(review.durationMs / 1_000).toFixed(1)}s
        </p>
      </div>
    );
  }

  const retry = engine?.phase === 'failed' || engine?.phase === 'unavailable';
  const action = retry ? onRetryInstall : onStart;
  const actionLabel =
    engine?.phase === 'installing'
      ? 'Downloading Stockfish…'
      : retry
        ? 'Retry Stockfish setup'
        : state?.phase === 'failed'
          ? 'Retry analysis'
          : 'Analyze game';

  return (
    <div className="scroll-thin min-h-0 space-y-3 overflow-y-auto p-3 text-xs leading-5 text-muted lg:flex-1">
      {engine?.phase === 'installing' && (
        <ProgressBar
          percent={engine.download?.percent ?? 0}
          label={`Downloading ${engine.version ?? 'Stockfish'}`}
        />
      )}

      {state?.phase === 'running' && (
        <ProgressBar
          percent={state.total > 0 ? (state.done / state.total) * 100 : 0}
          label={`Analyzing positions ${state.done}/${state.total}`}
        />
      )}

      {state?.phase === 'queued' && (
        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
          Review queued{engine?.phase === 'installing' ? ' — waiting for the engine' : ''}. It
          starts automatically.
        </p>
      )}

      {(state?.error ?? engine?.error) && (
        <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-red-200">
          {state?.error ?? engine?.error}
        </p>
      )}

      {engine?.phase === 'unavailable' && (
        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
          No Stockfish binary was found. Restart with downloads enabled, or point the server at a
          local engine with <code className="text-ink">--engine &lt;path&gt;</code>.
        </p>
      )}

      {engine?.phase === 'available' && (
        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
          {engine.name ?? 'Stockfish'} is ready (depth {engine.depth}). Analyze this game to get
          accuracy, move labels, and an evaluation graph.
        </p>
      )}

      {!engine && (
        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
          Checking the analysis engine…
        </p>
      )}

      <button
        type="button"
        className="btn btn-primary w-full py-2 text-xs"
        disabled={busy || engine?.phase === 'installing' || state?.phase === 'running'}
        onClick={action}
      >
        {actionLabel}
      </button>
    </div>
  );
}
