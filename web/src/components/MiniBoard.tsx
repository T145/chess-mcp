import type { Color } from '../../../src/shared/protocol';
import type { PieceKind } from '../lib/pieceThemes';
import { useBoardTheme } from '../lib/boardThemes';
import { usePieceTheme } from '../lib/pieceThemes';
import { PieceImage } from '../lib/pieceRenderers';

interface PreviewPiece {
  readonly color: 'white' | 'black';
  readonly kind: PieceKind;
}

const SYMBOLS: Readonly<Record<string, PieceKind | undefined>> = {
  p: 'p',
  n: 'n',
  b: 'b',
  r: 'r',
  q: 'q',
  k: 'k'
};

function pieceAt(symbol: string): PreviewPiece | null {
  const kind = SYMBOLS[symbol.toLowerCase()];
  if (!kind) return null;
  // Uppercase FEN symbols are White, lowercase are Black.
  return { color: symbol === symbol.toLowerCase() ? 'black' : 'white', kind };
}

/** Expand the piece placement field into 64 file-major entries (a8 first). */
function boardSquares(fen: string): (PreviewPiece | null)[] {
  const squares: (PreviewPiece | null)[] = Array.from({ length: 64 }, () => null);
  const ranks = (fen.split(' ')[0] ?? '').split('/');
  for (let rankIndex = 0; rankIndex < 8; rankIndex += 1) {
    const rank = ranks[rankIndex];
    if (!rank) continue;
    let file = 0;
    for (const symbol of rank) {
      const skip = Number(symbol);
      if (Number.isInteger(skip) && skip > 0) {
        file += skip;
        continue;
      }
      if (file >= 8) break;
      squares[rankIndex * 8 + file] = pieceAt(symbol);
      file += 1;
    }
  }
  return squares;
}

interface MiniSquare {
  readonly square: string;
  readonly piece: PreviewPiece | null;
  readonly dark: boolean;
}

/** The squares in display order for the side shown at the bottom. */
function displaySquares(fen: string, orientation: Color): MiniSquare[] {
  const grid = boardSquares(fen);
  const display: MiniSquare[] = [];
  for (let index = 0; index < 64; index += 1) {
    const row = Math.floor(index / 8);
    const column = index % 8;
    const file = orientation === 'white' ? column : 7 - column;
    const rankIndex = orientation === 'white' ? row : 7 - row;
    const rankFromBottom = 7 - rankIndex;
    display.push({
      square: `${String.fromCodePoint(97 + file)}${rankFromBottom + 1}`,
      piece: grid[rankIndex * 8 + file] ?? null,
      // a1 is a dark square; file + rank (from the bottom) gives the parity.
      dark: (file + rankFromBottom) % 2 === 0
    });
  }
  return display;
}

interface MiniBoardProps {
  readonly fen: string;
  /** Which side sits at the bottom; defaults to White. */
  readonly orientation?: Color;
  /** Squares to tint, e.g. the from/to squares of the move being previewed. */
  readonly highlight?: readonly string[] | null;
  readonly className?: string;
}

/**
 * A static board snapshot for game selection menus and hover previews. It uses
 * the account's chosen piece set and board colours, so an import candidate or
 * a hovered move looks like the board it belongs to.
 */
export function MiniBoard({
  fen,
  orientation = 'white',
  highlight = null,
  className = ''
}: Readonly<MiniBoardProps>) {
  const board = useBoardTheme();
  const pieceTheme = usePieceTheme();
  const squares = displaySquares(fen, orientation);
  const highlighted = new Set(highlight ?? []);

  return (
    <div
      className={`grid aspect-square overflow-hidden rounded-lg border border-line ${className}`}
      style={{
        // Explicit 1fr tracks keep each rank the same height as each file, so
        // the pieces cannot collapse the board into a short strip.
        gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
        gridTemplateRows: 'repeat(8, minmax(0, 1fr))'
      }}
      aria-hidden
    >
      {squares.map(({ square, piece, dark }) => (
        <div
          key={square}
          data-square={square}
          className="flex min-h-0 min-w-0 items-center justify-center overflow-hidden"
          style={{
            backgroundColor: highlighted.has(square)
              ? 'rgba(255, 213, 79, 0.72)'
              : dark
                ? board.dark
                : board.light
          }}
        >
          {piece ? (
            <PieceImage
              theme={pieceTheme}
              color={piece.color}
              kind={piece.kind}
              className="h-full w-full drop-shadow-sm"
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}
