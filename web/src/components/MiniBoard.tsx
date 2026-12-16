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

interface MiniBoardProps {
  readonly fen: string;
  readonly className?: string;
}

/**
 * A static board snapshot for game selection menus and previews. It uses the
 * account's chosen piece set and board colours, so an import candidate looks
 * like the board it will open into.
 */
export function MiniBoard({ fen, className = '' }: Readonly<MiniBoardProps>) {
  const board = useBoardTheme();
  const pieceTheme = usePieceTheme();
  const squares = boardSquares(fen);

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
      {squares.map((piece, index) => {
        const file = index % 8;
        const rank = 7 - Math.floor(index / 8);
        // a1 is a dark square; file + rank parity gives the same answer anywhere.
        const dark = (file + rank) % 2 === 0;
        return (
          <div
            key={`${String.fromCodePoint(97 + file)}${rank + 1}`}
            className="flex min-h-0 min-w-0 items-center justify-center overflow-hidden"
            style={{ backgroundColor: dark ? board.dark : board.light }}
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
        );
      })}
    </div>
  );
}
