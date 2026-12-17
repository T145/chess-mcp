import { useMemo } from 'react';

import { readMaterial } from '../../../src/shared/material';
import type {
  Color,
  MoveInput,
  MoveQuality,
  MoveRecord,
  PublicGame
} from '../../../src/shared/protocol';
import type { StoredAccount } from '../lib/account';
import { opposite } from '../lib/gameView';
import type { SeatProfiles } from '../lib/seatProfiles';
import { activeColor } from '../lib/status';
import { useFitSquare, useMeasuredHeight } from '../lib/useFitSquare';
import { useMediaQuery } from '../lib/useMediaQuery';
import { Board } from './Board';
import { EvalBar, EVAL_BAR_WIDTH } from './EvalBar';
import { PlayerCard } from './PlayerCard';

/** Gap between the eval bar and the board, reserved with the bar when fitting. */
const EVAL_BAR_GAP = 6;

/** The position on the board right now: live, reviewed, or staged by a quiz. */
interface BoardView {
  readonly fen: string;
  readonly moves: readonly MoveRecord[];
  readonly lastMove: MoveRecord | null;
}

interface GameBoardColumnProps {
  readonly game: Readonly<PublicGame>;
  readonly view: BoardView;
  readonly account: StoredAccount | null;
  readonly seatProfiles: SeatProfiles;
  readonly orientation: Color;
  readonly mySeat: Color | null;
  readonly clockMsFor: (color: Color) => number | null;
  readonly clockRunning: boolean;
  readonly isReviewing: boolean;
  readonly evalCp: number | null;
  readonly canMove: boolean;
  readonly busy: boolean;
  readonly onMove: (move: Readonly<MoveInput>) => void;
  readonly bestMove: { readonly from: string; readonly to: string } | null;
  readonly bookMove: { readonly from: string; readonly to: string } | null;
  readonly moveQuality: MoveQuality | null;
  readonly previewing: boolean;
}

/**
 * The board with a player card above and below it, sized to whatever room the
 * page leaves. Fitting lives here because it is the column's own problem: each
 * card wrapper carries its gap, so the measured heights are exactly the room the
 * board must leave. Only `lg` and up pins the column to the viewport; on a phone
 * the page scrolls, so the board keeps the full width instead of shrinking.
 */
export function GameBoardColumn({
  game,
  view,
  account,
  seatProfiles,
  orientation,
  mySeat,
  clockMsFor,
  clockRunning,
  isReviewing,
  evalCp,
  canMove,
  busy,
  onMove,
  bestMove,
  bookMove,
  moveQuality,
  previewing
}: Readonly<GameBoardColumnProps>) {
  const material = useMemo(() => readMaterial(view.fen, view.moves), [view.fen, view.moves]);
  const clock = game.clock;
  const turnColor = activeColor(game);
  const topColor: Color = orientation === 'white' ? 'black' : 'white';
  const bottomColor: Color = opposite(topColor);

  const [topCardRef, topCardHeight] = useMeasuredHeight();
  const [bottomCardRef, bottomCardHeight] = useMeasuredHeight();
  const pinnedToViewport = useMediaQuery('(min-width: 64rem)');
  // The reserve is everything the board shares its row and column with: the eval
  // bar and its gap beside the board, and the two cards above and below it.
  const { ref: boardSlotRef, size: boardSize } = useFitSquare(
    evalCp === null ? 0 : EVAL_BAR_WIDTH + EVAL_BAR_GAP,
    pinnedToViewport ? topCardHeight + bottomCardHeight : 0
  );

  /** The account card data for a seat, falling back to the signed-in cache. */
  const profileFor = (color: Color) => {
    const id = game.seats[color].profileId;
    if (!id) return null;
    const loaded = seatProfiles[id];
    if (loaded) return loaded;
    return account?.id === id ? account : null;
  };

  // Before the first measurement the board simply fills the column; afterwards
  // the player bars and board share one exact square so they line up. The eval
  // bar is reserved in review mode, and the whole group spans the extra width.
  const boardFrameStyle = boardSize > 0 ? { width: boardSize } : undefined;
  const groupStyle =
    boardSize > 0
      ? { width: boardSize + (evalCp === null ? 0 : EVAL_BAR_WIDTH + EVAL_BAR_GAP) }
      : undefined;

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <div ref={boardSlotRef} className="flex min-h-0 w-full flex-1 items-center justify-center">
        <div className="flex flex-col items-center" style={groupStyle}>
          <div ref={topCardRef} className="w-full pb-1.5">
            <PlayerCard
              color={topColor}
              game={game}
              profile={profileFor(topColor)}
              captured={material[topColor].captured}
              advantage={topColor === 'white' ? material.advantage : -material.advantage}
              clockMs={clockMsFor(topColor)}
              clockCategory={clock?.category ?? null}
              clockActive={clockRunning && !isReviewing && turnColor === topColor}
              isActive={!isReviewing && turnColor === topColor}
              isYou={mySeat === topColor}
            />
          </div>
          <div className="flex w-full items-center justify-center" style={{ gap: EVAL_BAR_GAP }}>
            {evalCp !== null && boardSize > 0 && (
              <EvalBar cp={evalCp} orientation={orientation} height={boardSize} />
            )}
            {/* Never let flexbox squeeze the board: its width is the fitted size. */}
            <div className="w-full shrink-0" style={boardFrameStyle}>
              <Board
                game={game}
                orientation={orientation}
                canMove={canMove && !busy}
                onMove={onMove}
                bestMove={previewing ? null : bestMove}
                bookMove={previewing ? null : bookMove}
                moveQuality={previewing ? null : moveQuality}
                previewMode={previewing}
                {...(isReviewing ? { position: view.fen, lastMove: view.lastMove } : {})}
              />
            </div>
          </div>
          <div ref={bottomCardRef} className="w-full pt-1.5">
            <PlayerCard
              color={bottomColor}
              game={game}
              profile={profileFor(bottomColor)}
              captured={material[bottomColor].captured}
              advantage={bottomColor === 'white' ? material.advantage : -material.advantage}
              clockMs={clockMsFor(bottomColor)}
              clockCategory={clock?.category ?? null}
              clockActive={clockRunning && !isReviewing && turnColor === bottomColor}
              isActive={!isReviewing && turnColor === bottomColor}
              isYou={mySeat === bottomColor}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
