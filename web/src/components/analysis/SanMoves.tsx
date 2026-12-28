import { Fragment, useId } from 'react';

import type { Color } from '../../../../src/shared/protocol';
import type { PreviewHandlers, SanMoveToken } from '../../lib/analysis';
import { pieceGlyphClass, splitSan } from '../../lib/sanText';

/** One SAN move with the piece letter drawn as its Chess V3 glyph. */
export function SanGlyphs({ san, color }: Readonly<{ san: string; color: Color }>) {
  const { piece, rest } = splitSan(san);
  if (!piece) return rest;
  return (
    <>
      <span className="sr-only">{piece.toUpperCase()}</span>
      <span className={pieceGlyphClass(piece, color)} aria-hidden="true" />
      {rest}
    </>
  );
}

/** The move number before a move, or null for Black's move inside a pair. */
function movePrefix(index: number, startPly: number, color: Color): string | null {
  const ply = startPly + index;
  const number = Math.floor(ply / 2) + 1;
  if (color === 'white') return `${number}.`;
  return index === 0 ? `${number}...` : null;
}

interface SanMovesProps {
  readonly moves: readonly SanMoveToken[];
  /** Plies already played before the first move of this sequence. */
  readonly startPly: number;
  /** When given, hovering a token with a preview raises the mini board. */
  readonly preview?: PreviewHandlers;
}

/**
 * A numbered variation in the move-list style: `17... [glyph]g4 18. [glyph]h1`.
 * The glyph is decorative; its letter is in the text for screen readers.
 */
export function SanMoves({ moves, startPly, preview }: Readonly<SanMovesProps>) {
  const id = useId();
  const tokens = moves.map((move, offset) => ({
    key: `${startPly + offset}:${move.san}`,
    prefix: movePrefix(offset, startPly, move.color),
    move
  }));
  return (
    <>
      {tokens.map((token, position) => {
        const board = token.move.preview ?? null;
        const previewId = `${id}:${token.key}`;
        const hoverable = preview !== undefined && board !== null;
        return (
          <Fragment key={token.key}>
            <span
              data-testid={hoverable ? 'san-move' : undefined}
              className={hoverable ? 'rounded-sm hover:bg-white/10' : undefined}
              onMouseEnter={
                hoverable
                  ? (event) => {
                      preview.show(previewId, board, { x: event.clientX, y: event.clientY });
                    }
                  : undefined
              }
              onMouseLeave={
                hoverable
                  ? () => {
                      preview.hide(previewId);
                    }
                  : undefined
              }
            >
              {token.prefix !== null && <span className="text-muted">{token.prefix} </span>}
              <SanGlyphs san={token.move.san} color={token.move.color} />
            </span>
            {position < tokens.length - 1 ? ' ' : null}
          </Fragment>
        );
      })}
    </>
  );
}
