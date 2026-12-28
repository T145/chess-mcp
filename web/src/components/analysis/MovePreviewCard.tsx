import type { Color } from '../../../../src/shared/protocol';
import type { BoardPreview, PreviewPoint } from '../../lib/analysis';
import { MiniBoard } from '../MiniBoard';

/** Side of the preview board, and the padding around it, in pixels. */
const BOARD_SIDE = 196;
const CARD_PADDING = 8;
const POINTER_GAP = 16;

interface MovePreviewCardProps {
  readonly board: BoardPreview;
  readonly point: PreviewPoint;
  readonly orientation: Color;
}

/**
 * Floating mini board shown while a move is hovered: the position after that
 * move with its from/to squares tinted. It sits beside the pointer and is kept
 * inside the viewport, flipping to the other side when it would overflow.
 */
export function MovePreviewCard({ board, point, orientation }: Readonly<MovePreviewCardProps>) {
  const width = BOARD_SIDE + CARD_PADDING * 2;
  let left = point.x + POINTER_GAP;
  if (left + width + POINTER_GAP > window.innerWidth) left = point.x - width - POINTER_GAP;
  left = Math.max(POINTER_GAP, Math.min(left, window.innerWidth - width - POINTER_GAP));
  const top = Math.max(
    POINTER_GAP,
    Math.min(point.y - width / 2, window.innerHeight - width - POINTER_GAP)
  );

  return (
    <div
      data-testid="move-preview"
      aria-hidden
      className="pointer-events-none fixed z-50 rounded-xl border border-line bg-panel p-2 shadow-2xl"
      style={{ left, top, width }}
    >
      <MiniBoard
        fen={board.fen}
        orientation={orientation}
        highlight={[board.lastMove.from, board.lastMove.to]}
      />
    </div>
  );
}
