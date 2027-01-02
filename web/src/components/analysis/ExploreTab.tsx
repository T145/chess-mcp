import { useId } from 'react';

import {
  bookContinuations,
  lichessAnalysisUrl,
  type OpeningBook
} from '../../../../src/shared/openings';
import type { Color, OpeningInfo } from '../../../../src/shared/protocol';
import { parseUciMove, type BoardPreview, type PreviewHandlers } from '../../lib/analysis';
import { OpeningLabel } from '../OpeningLabel';
import { GameExplorer } from './GameExplorer';
import { SanGlyphs } from './SanMoves';

interface BookMove {
  readonly uci: string;
  readonly san: string;
  readonly fenAfter: string;
}

/** The position a book move reaches, for the hover preview. */
function bookMovePreview(entry: Readonly<BookMove>, turn: Color): BoardPreview | null {
  const move = parseUciMove(entry.uci);
  if (move === null || typeof move === 'string') return null;
  return {
    fen: entry.fenAfter,
    lastMove: {
      san: entry.san,
      from: move.from,
      to: move.to,
      color: turn,
      ...(move.promotion ? { promotion: move.promotion } : {})
    }
  };
}

interface ExploreTabProps {
  readonly fen: string;
  /** Side to move in `fen`, so each book move can draw its own piece glyph. */
  readonly turn: Color;
  readonly book: OpeningBook | null;
  readonly opening: OpeningInfo | null;
  readonly onPlayUci: (uci: string) => void;
  readonly preview?: PreviewHandlers;
}

/** Opening theory for the position on the board, from the local book. */
export function ExploreTab({
  fen,
  turn,
  book,
  opening,
  onPlayUci,
  preview
}: Readonly<ExploreTabProps>) {
  const continuations = book ? bookContinuations(fen, book) : [];
  const idPrefix = useId();

  return (
    <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
      {opening && (
        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-[11px] leading-4">
          <OpeningLabel opening={opening} fen={fen} />
        </p>
      )}

      {book === null ? (
        <p className="text-muted">Loading the opening book…</p>
      ) : (
        <section>
          <h2 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
            Book moves
          </h2>
          {continuations.length === 0 ? (
            <p className="text-muted">No book moves from this position.</p>
          ) : (
            <ul className="space-y-1">
              {continuations.map((entry) => {
                const board = bookMovePreview(entry, turn);
                const previewId = `${idPrefix}:${entry.uci}`;
                return (
                  <li key={entry.uci}>
                    <button
                      type="button"
                      title={entry.opening ? entry.opening.name : 'Play this book move'}
                      className="flex w-full items-center gap-2 rounded-lg border border-line bg-panel-2 px-2.5 py-1.5 text-left transition-colors hover:border-accent/50 hover:bg-white/5"
                      onMouseEnter={
                        preview !== undefined && board !== null
                          ? (event) => {
                              preview.show(previewId, board, {
                                x: event.clientX,
                                y: event.clientY
                              });
                            }
                          : undefined
                      }
                      onMouseLeave={
                        preview !== undefined && board !== null
                          ? () => {
                              preview.hide(previewId);
                            }
                          : undefined
                      }
                      onClick={() => {
                        onPlayUci(entry.uci);
                      }}
                    >
                      <span className="shrink-0 text-[13px] text-ink">
                        <SanGlyphs san={entry.san} color={turn} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-muted">
                        {entry.opening?.name ?? ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <GameExplorer fen={fen} onPlayUci={onPlayUci} />

      <p className="text-[11px] leading-5 text-muted">
        Theory comes from the local opening book.{' '}
        <a
          href={lichessAnalysisUrl(fen)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-accent-strong underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
        >
          Open on Lichess
        </a>
      </p>
    </div>
  );
}
