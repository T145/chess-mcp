import type { CSSProperties } from 'react';

import type { BoardThemeEntry } from '../lib/boardThemes';
import { PieceImage } from '../lib/pieceRenderers';
import type { PieceColor, PieceKind, PieceThemeCatalogEntry } from '../lib/pieceThemes';

type PreviewPiece = { readonly color: PieceColor; readonly kind: PieceKind } | null;

interface PreviewCell {
  /** 0-based column counted from the a-file: f is 5, g is 6, h is 7. */
  readonly column: number;
  readonly piece: PreviewPiece;
}

/** The corner the preview crops: the right-hand files of ranks 8, 7 and 6. */
const PREVIEW_ROWS: readonly {
  readonly rank: number;
  readonly cells: readonly PreviewCell[];
}[] = [
  {
    rank: 8,
    cells: [
      { column: 5, piece: { color: 'black', kind: 'b' } },
      { column: 6, piece: { color: 'black', kind: 'q' } },
      { column: 7, piece: { color: 'black', kind: 'p' } }
    ]
  },
  {
    rank: 7,
    cells: [
      { column: 5, piece: null },
      { column: 6, piece: null },
      { column: 7, piece: null }
    ]
  },
  {
    rank: 6,
    cells: [
      { column: 5, piece: { color: 'white', kind: 'n' } },
      { column: 6, piece: { color: 'white', kind: 'k' } },
      { column: 7, piece: { color: 'white', kind: 'r' } }
    ]
  }
];

/** A board render is the whole 8×8 grid; one tile is an eighth of it. */
const BOARD_SPAN = 8;

interface ThemePreviewProps {
  readonly board: BoardThemeEntry;
  readonly pieces: PieceThemeCatalogEntry;
}

/** One square of the chosen board, carrying the piece that stands on it, if any. */
function PreviewSquare({
  board,
  pieces,
  rank,
  cell
}: Readonly<{
  board: BoardThemeEntry;
  pieces: PieceThemeCatalogEntry;
  rank: number;
  cell: PreviewCell;
}>) {
  const { column, piece } = cell;
  const style: CSSProperties = {
    // a1 is dark, so a square is light when its file and rank agree in parity.
    backgroundColor: (rank + column) % 2 === 0 ? board.light : board.dark
  };

  if (board.textureUrl !== null) {
    // The texture is the finished 8×8 board render, so the tile shows its own
    // square of that one image instead of the whole board shrunk to fit.
    style.backgroundImage = `url(${board.textureUrl})`;
    style.backgroundSize = `${BOARD_SPAN * 100}% ${BOARD_SPAN * 100}%`;
    style.backgroundPosition = `${(column * 100) / (BOARD_SPAN - 1)}% ${
      ((BOARD_SPAN - rank) * 100) / (BOARD_SPAN - 1)
    }%`;
  }

  return (
    <div
      data-square={`${String.fromCodePoint(97 + column)}${rank}`}
      className="flex aspect-square flex-1 items-center justify-center"
      style={style}
    >
      {piece !== null && (
        <PieceImage
          theme={pieces}
          color={piece.color}
          kind={piece.kind}
          className="h-[88%] w-[88%]"
        />
      )}
    </div>
  );
}

/** Nine tiles of the chosen board and piece set, beside the pickers. */
export function ThemePreview({ board, pieces }: ThemePreviewProps) {
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-col overflow-hidden rounded-md">
        {PREVIEW_ROWS.map((row) => (
          <div key={row.rank} className="flex items-stretch">
            <span className="flex w-4 items-center text-[11px] font-semibold text-muted">
              {row.rank}
            </span>
            {row.cells.map((cell) => (
              <PreviewSquare
                key={cell.column}
                board={board}
                pieces={pieces}
                rank={row.rank}
                cell={cell}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
