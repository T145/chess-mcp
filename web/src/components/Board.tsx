import { Chess, SQUARES, type Square } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import type { MoveInput, MoveQuality, MoveRecord, PublicGame } from '../../../src/shared/protocol';
import type { BoardArrow } from '../lib/boardArrows';
import { createPieceRenderers, PieceImage } from '../lib/pieceRenderers';
import { useBoardTheme } from '../lib/boardThemes';
import { usePieceTheme } from '../lib/pieceThemes';
import { badgePosition } from '../lib/boardGeometry';
import { QUALITY_STYLES } from '../lib/review';
import { BoardArrows } from './BoardArrows';
import { MoveBadge } from './MoveBadge';

interface BoardProps {
  /** Live game position; omit when `position` is supplied (course/lesson mode). */
  readonly game?: PublicGame;
  readonly orientation: 'white' | 'black';
  readonly canMove: boolean;
  readonly onMove: (move: Readonly<MoveInput>) => void;
  /** Called when a dragged piece is dropped on an illegal destination. */
  readonly onIllegalMove?: () => void;
  /** Explicit FEN, used by course lessons and quizzes. */
  readonly position?: string;
  /** Review/course mode: highlight this move instead of the game's last move. */
  readonly lastMove?: MoveRecord | null;
  /** Puzzle hint mode: tint one square, e.g. the piece that should move. */
  readonly highlightSquare?: string | null;
  /** Review mode: arrows for the engine's choice, forks, and enabled moves. */
  readonly arrows?: readonly BoardArrow[];
  /** Preview mode: veils the board while walking an engine variation. */
  readonly previewMode?: boolean;
  /** Review mode: Chess.com-style badge and square colours for this move. */
  readonly moveQuality?: MoveQuality | null;
}

interface PendingPromotion {
  from: string;
  to: string;
}

const SQUARE_SET = new Set<string>(SQUARES);

/** Shared empty arrow list, so the default prop keeps a stable reference. */
const NO_ARROWS: readonly BoardArrow[] = [];

function isSquare(value: string): value is Square {
  return SQUARE_SET.has(value);
}

function kingSquare(chess: Readonly<Chess>, color: 'w' | 'b'): string | null {
  for (const row of chess.board()) {
    for (const piece of row) {
      if (piece && piece.type === 'k' && piece.color === color) return piece.square;
    }
  }
  return null;
}

export function Board({
  game,
  orientation,
  canMove,
  onMove,
  onIllegalMove,
  position,
  lastMove: lastMoveOverride,
  highlightSquare = null,
  arrows = NO_ARROWS,
  previewMode = false,
  moveQuality = null
}: BoardProps) {
  const fen = position ?? game?.fen ?? '8/8/8/8/8/8/8/8 w - - 0 1';
  const lastMove = lastMoveOverride === undefined ? (game?.lastMove ?? null) : lastMoveOverride;
  const chess = useMemo(() => new Chess(fen), [fen]);
  const [selected, setSelected] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const promotionDialog = useRef<HTMLDialogElement>(null);
  const [positionFen, setPositionFen] = useState(fen);
  const shellRef = useRef<HTMLDivElement>(null);
  // The review badge is placed in board pixels, so the board's pixel size has to
  // be known here instead of delegated to CSS percentages.
  const [boardPixels, setBoardPixels] = useState(0);
  useLayoutEffect(() => {
    const element = shellRef.current;
    if (!element) return () => {};
    const measure = (width: number): void => {
      setBoardPixels((current) => (Math.abs(current - width) < 0.01 ? current : width));
    };
    measure(element.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) measure(entry.contentRect.width);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  const pieceTheme = usePieceTheme();
  const boardTheme = useBoardTheme();
  const textureUrl = boardTheme.textureUrl;
  const pieces = useMemo(() => createPieceRenderers(pieceTheme), [pieceTheme]);
  const badge = useMemo(
    () =>
      moveQuality && lastMove && boardPixels > 0
        ? badgePosition(orientation, lastMove.to, boardPixels, window.devicePixelRatio)
        : null,
    [boardPixels, lastMove, moveQuality, orientation]
  );

  // Adjust transient UI state during render when the server position changes.
  // This avoids an effect that would cause an extra render pass.
  if (positionFen !== fen) {
    setPositionFen(fen);
    setSelected(null);
    setPendingPromotion(null);
  }

  useEffect(() => {
    const dialog = promotionDialog.current;
    if (!dialog) return;
    if (pendingPromotion && !dialog.open) dialog.showModal();
    if (!pendingPromotion && dialog.open) dialog.close();
  }, [pendingPromotion]);

  const destinationMoves = useMemo(() => {
    if (!selected || !isSquare(selected)) return [];
    try {
      return chess.moves({ square: selected, verbose: true });
    } catch {
      return [];
    }
  }, [chess, selected]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};

    if (lastMove) {
      const highlight = moveQuality ? QUALITY_STYLES[moveQuality].highlight : null;
      styles[lastMove.from] = { background: highlight ?? 'rgba(255, 213, 79, 0.28)' };
      styles[lastMove.to] = { background: highlight ?? 'rgba(255, 213, 79, 0.36)' };
    }

    if (highlightSquare) {
      styles[highlightSquare] = {
        ...styles[highlightSquare],
        background: 'rgba(127, 166, 80, 0.4)'
      };
    }

    if (selected) {
      styles[selected] = {
        ...styles[selected],
        background: 'rgba(127, 166, 80, 0.42)'
      };
    }

    for (const move of destinationMoves) {
      const capture = Boolean(move.captured);
      styles[move.to] = {
        ...styles[move.to],
        background: capture
          ? 'radial-gradient(circle, transparent 54%, rgba(13, 16, 20, 0.28) 55%)'
          : 'radial-gradient(circle, rgba(13, 16, 20, 0.22) 18%, transparent 19%)'
      };
    }

    if (chess.inCheck()) {
      const king = kingSquare(chess, chess.turn());
      if (king) {
        styles[king] = {
          ...styles[king],
          background: 'radial-gradient(circle, rgba(224, 93, 93, 0.85) 12%, transparent 68%)'
        };
      }
    }

    return styles;
  }, [chess, destinationMoves, highlightSquare, lastMove, moveQuality, selected]);

  const needsPromotion = (from: string, to: string): boolean => {
    if (!isSquare(from) || !isSquare(to)) return false;
    const piece = chess.get(from);
    if (!piece || piece.type !== 'p') return false;
    const targetRank = to[1];
    return (
      (piece.color === 'w' && targetRank === '8') || (piece.color === 'b' && targetRank === '1')
    );
  };

  const attemptMove = (from: string, to: string): boolean => {
    if (!canMove || !isSquare(from) || !isSquare(to)) return false;

    const legal = chess.moves({ square: from, verbose: true }).some((move) => move.to === to);
    if (!legal) return false;

    if (needsPromotion(from, to)) {
      setPendingPromotion({ from, to });
      setSelected(null);
      return false;
    }

    setSelected(null);
    onMove({ from, to });
    return true;
  };

  const onPieceDrop = ({
    sourceSquare,
    targetSquare
  }: Readonly<{
    sourceSquare: string;
    targetSquare: string | null;
  }>): boolean => {
    if (!targetSquare) return false;
    const moved = attemptMove(sourceSquare, targetSquare);
    if (
      !moved &&
      canMove &&
      isSquare(sourceSquare) &&
      isSquare(targetSquare) &&
      !needsPromotion(sourceSquare, targetSquare)
    ) {
      onIllegalMove?.();
    }
    return moved;
  };

  const onSquareClick = ({
    piece,
    square
  }: Readonly<{
    piece: Readonly<{ pieceType: string }> | null;
    square: string;
  }>) => {
    if (!canMove) return;

    if (selected) {
      if (square === selected) {
        setSelected(null);
        return;
      }
      if (attemptMove(selected, square)) return;
    }

    if (!piece) {
      setSelected(null);
      return;
    }

    if (piece.pieceType.startsWith(chess.turn())) {
      setSelected(square === selected ? null : square);
    } else {
      setSelected(null);
    }
  };

  const playPromotion = (promotion: 'q' | 'r' | 'b' | 'n') => {
    if (!pendingPromotion) return;
    const { from, to } = pendingPromotion;
    setPendingPromotion(null);
    onMove({ from, to, promotion });
  };

  const promotionColor = chess.turn() === 'w' ? 'white' : 'black';

  return (
    <div className="relative">
      <div ref={shellRef} className="board-shell">
        <Chessboard
          options={{
            position: fen,
            boardOrientation: orientation,
            pieces,
            allowDragging: canMove && !pendingPromotion,
            canDragPiece: ({ piece }) =>
              canMove && !pendingPromotion && piece.pieceType.startsWith(chess.turn()),
            onPieceDrop,
            onSquareClick,
            squareStyles,
            // A texture already paints the squares, so let it show through.
            lightSquareStyle: { backgroundColor: textureUrl ? 'transparent' : boardTheme.light },
            darkSquareStyle: { backgroundColor: textureUrl ? 'transparent' : boardTheme.dark },
            dropSquareStyle: { boxShadow: 'inset 0 0 0 3px rgba(255,255,255,0.55)' },
            animationDurationInMs: 180,
            showAnimations: true,
            showNotation: true,
            boardStyle: {
              borderRadius: 0,
              ...(textureUrl
                ? { backgroundImage: `url(${textureUrl})`, backgroundSize: 'cover' }
                : {})
            },
            allowDrawingArrows: false
          }}
        />
      </div>
      {previewMode && (
        <div
          className="pointer-events-none absolute inset-0 z-10 rounded-md bg-white/15"
          aria-hidden
        />
      )}
      {badge && moveQuality && (
        <div
          className="pointer-events-none absolute z-20 flex"
          style={{
            left: badge.left,
            top: badge.top,
            width: badge.size,
            height: badge.size
          }}
        >
          <MoveBadge quality={moveQuality} size="100%" className="h-full w-full" />
        </div>
      )}
      <BoardArrows arrows={arrows} orientation={orientation} />

      <dialog
        ref={promotionDialog}
        className="dialog-panel rounded-xl border border-line bg-panel p-5 text-ink shadow-2xl"
        onCancel={(event) => {
          event.preventDefault();
          setPendingPromotion(null);
        }}
        onClose={() => {
          setPendingPromotion(null);
        }}
      >
        <p className="mb-3 text-sm font-semibold">Promote pawn to</p>
        <div className="grid grid-cols-4 gap-2">
          {(['q', 'r', 'b', 'n'] as const).map((piece) => (
            <button
              key={piece}
              type="button"
              className="btn btn-secondary flex h-14 items-center justify-center"
              onClick={() => {
                playPromotion(piece);
              }}
              aria-label={`Promote to ${piece}`}
            >
              <PieceImage
                theme={pieceTheme}
                color={promotionColor}
                kind={piece}
                className="h-10 w-10"
              />
            </button>
          ))}
        </div>
      </dialog>
    </div>
  );
}
