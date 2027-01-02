import type { MoveInput, MoveRecord } from '../../../src/shared/protocol';
import type { PuzzleHint, PuzzleView } from '../../../src/shared/puzzles';
import { useFitSquare } from '../lib/useFitSquare';
import { Board } from './Board';

/** The puzzle board shared by the training page and the Daily Puzzle page. */
export function PuzzleBoard({
  puzzle,
  fen,
  busy,
  canMove,
  lastMove,
  hint,
  onMove
}: Readonly<{
  puzzle: PuzzleView | null;
  fen: string | null;
  busy: boolean;
  canMove: boolean;
  lastMove: MoveRecord | null;
  hint: PuzzleHint | null;
  onMove: (move: Readonly<MoveInput>) => void;
}>) {
  const { ref: boardSlotRef, size: boardSize } = useFitSquare();
  const hintSquare = hint && !hint.to ? (hint.from ?? null) : null;
  const hintArrows =
    hint?.from && hint.to ? [{ from: hint.from, to: hint.to, tone: 'enabled' as const }] : [];

  return (
    <section className="flex min-h-0 min-w-0 items-center justify-center">
      <div ref={boardSlotRef} className="flex h-full w-full items-center justify-center">
        <div className="w-full" style={boardSize > 0 ? { width: boardSize } : undefined}>
          {fen && puzzle ? (
            <Board
              position={fen}
              orientation={puzzle.solverColor}
              canMove={canMove}
              onMove={onMove}
              lastMove={lastMove}
              highlightSquare={hintSquare}
              arrows={hintArrows}
            />
          ) : (
            <div className="panel flex aspect-square items-center justify-center p-6 text-center text-sm text-muted">
              {busy ? 'Loading a puzzle…' : 'No puzzle matches those filters.'}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
