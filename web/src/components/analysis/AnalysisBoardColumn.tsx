import type { Color, MoveInput, MoveQuality, MoveRecord } from '../../../../src/shared/protocol';
import type { BoardArrow } from '../../lib/boardArrows';
import { useFitSquare, useMeasuredHeight } from '../../lib/useFitSquare';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { Board } from '../Board';
import { EvalBar, EVAL_BAR_WIDTH } from '../EvalBar';
import { UserIcon } from '../Icons';

/** Gap between the eval bar and the board, reserved with the bar when fitting. */
const EVAL_BAR_GAP = 6;

function SideStrip({ color, active }: Readonly<{ color: Color; active: boolean }>) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-panel-2 text-muted">
        <UserIcon className="h-4 w-4" />
      </span>
      <span className="text-sm font-semibold capitalize">{color}</span>
      {active && (
        <span
          className="live-dot h-2 w-2 rounded-full bg-accent"
          title={`${color} to move`}
          aria-hidden
        />
      )}
    </div>
  );
}

interface AnalysisBoardColumnProps {
  readonly fen: string;
  readonly orientation: Color;
  /** Side to move, marked beside its name. */
  readonly turn: Color;
  readonly lastMove: MoveRecord | null;
  /** White-POV centipawns for the eval bar; the bar shows level until one arrives. */
  readonly evalCp: number | null;
  readonly bestMove: { readonly from: string; readonly to: string } | null;
  /** Verdict for the move that reached this position, pinned beside the board. */
  readonly moveQuality: MoveQuality | null;
  readonly onMove: (move: Readonly<MoveInput>) => void;
}

/**
 * The analysis board beside its eval bar, with a side label above and below,
 * sized to whatever room the page leaves. Mirrors the game board column so the
 * two board views feel alike.
 */
export function AnalysisBoardColumn({
  fen,
  orientation,
  turn,
  lastMove,
  evalCp,
  bestMove,
  moveQuality,
  onMove
}: Readonly<AnalysisBoardColumnProps>) {
  const topColor: Color = orientation === 'white' ? 'black' : 'white';
  const bottomColor: Color = orientation === 'white' ? 'white' : 'black';
  const [topRef, topHeight] = useMeasuredHeight();
  const [bottomRef, bottomHeight] = useMeasuredHeight();
  const pinnedToViewport = useMediaQuery('(min-width: 64rem)');
  const { ref: boardSlotRef, size: boardSize } = useFitSquare(
    EVAL_BAR_WIDTH + EVAL_BAR_GAP,
    pinnedToViewport ? topHeight + bottomHeight : 0
  );

  const boardFrameStyle = boardSize > 0 ? { width: boardSize } : undefined;
  const groupStyle =
    boardSize > 0 ? { width: boardSize + EVAL_BAR_WIDTH + EVAL_BAR_GAP } : undefined;
  const arrows: readonly BoardArrow[] = bestMove
    ? [{ from: bestMove.from, to: bestMove.to, tone: 'best' }]
    : [];

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <div ref={boardSlotRef} className="flex min-h-0 w-full flex-1 items-center justify-center">
        <div className="flex flex-col items-center" style={groupStyle}>
          <div ref={topRef} className="w-full pb-1.5">
            <SideStrip color={topColor} active={turn === topColor} />
          </div>
          <div className="flex w-full items-center justify-center" style={{ gap: EVAL_BAR_GAP }}>
            {boardSize > 0 && (
              <EvalBar cp={evalCp ?? 0} orientation={orientation} height={boardSize} />
            )}
            {/* Never let flexbox squeeze the board: its width is the fitted size. */}
            <div className="w-full shrink-0" style={boardFrameStyle}>
              <Board
                position={fen}
                orientation={orientation}
                canMove
                onMove={onMove}
                lastMove={lastMove}
                arrows={arrows}
                moveQuality={moveQuality}
              />
            </div>
          </div>
          <div ref={bottomRef} className="w-full pt-1.5">
            <SideStrip color={bottomColor} active={turn === bottomColor} />
          </div>
        </div>
      </div>
    </section>
  );
}
