import { Fragment, useMemo, type ReactNode } from 'react';

import type { InformationalLesson } from '../../../../src/shared/course';
import type { MoveRecord } from '../../../../src/shared/protocol';
import { emphasisRuns } from '../../lib/emphasis';
import type { PieceKind } from '../../lib/pieceThemes';
import { parseSanText, type SanAnchor, type SanMove } from '../../lib/sanText';

/** The move a reading shows on the board, keyed by its place in the text. */
export interface InfoMoveSelection {
  readonly index: number;
  readonly fen: string;
  readonly lastMove: MoveRecord;
}

interface InfoLessonProps {
  readonly lesson: InformationalLesson;
  /** The course's line, which places the reading's move numbers on a board. */
  readonly anchor: Readonly<SanAnchor>;
  readonly selectedIndex: number | null;
  readonly onSelectMove: (selection: InfoMoveSelection | null) => void;
}

/** The glyph class of the bundled Chess V3 icon font for each piece. */
const PIECE_CLASSES: Readonly<Record<PieceKind, string>> = {
  k: 'king',
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
  p: 'pawn'
};

function moveLabel(move: Readonly<SanMove>): string {
  return `${move.moveNumber}${move.side === 'black' ? '...' : '.'} ${move.san}`;
}

interface MoveTokenProps {
  readonly index: number;
  readonly move: SanMove;
  readonly selected: boolean;
  readonly onSelect: (selection: InfoMoveSelection | null) => void;
}

/**
 * One move inside a reading: the piece letter becomes the Chess V3 glyph the
 * chess.com move list uses (`2... [knight]f6`), drawn in the move's own text
 * colour, and a move whose position is known can be clicked to show it on the
 * board.
 */
function MoveToken({ index, move, selected, onSelect }: Readonly<MoveTokenProps>) {
  const { fen, from, to } = move;
  const tone = selected
    ? 'bg-accent/25 text-accent-strong'
    : fen === null
      ? 'text-ink'
      : 'text-ink hover:bg-white/10';
  const content = (
    <>
      {move.piece && (
        <>
          <span className="sr-only">{move.piece.toUpperCase()}</span>
          <span
            className={`move-piece ${PIECE_CLASSES[move.piece]}-${move.side}`}
            aria-hidden="true"
          />
        </>
      )}
      {move.rest}
    </>
  );

  if (fen === null || from === null || to === null) {
    return <span className={`rounded px-0.5 font-semibold ${tone}`}>{content}</span>;
  }

  return (
    <button
      type="button"
      className={`-mx-0.5 rounded px-0.5 font-semibold transition-colors ${tone}`}
      aria-pressed={selected}
      aria-label={move.san}
      title={`Show ${moveLabel(move)} on the board`}
      onClick={() => {
        if (selected) {
          onSelect(null);
          return;
        }
        onSelect({ index, fen, lastMove: { san: move.san, from, to, color: move.side } });
      }}
    >
      {content}
    </button>
  );
}

/** Reading text: the author's `*emphasis*` draws as italics (a work's title). */
function ReadingText({ text }: Readonly<{ text: string }>): ReactNode {
  let offset = 0;
  return emphasisRuns(text).map((run) => {
    const key = `${run.italic ? 'em' : 'text'}:${offset}`;
    offset += run.text.length;
    return run.italic ? <em key={key}>{run.text}</em> : <Fragment key={key}>{run.text}</Fragment>;
  });
}

/** An informational lesson: the reading (with clickable moves) and its sources. */
export function InfoLesson({
  lesson,
  anchor,
  selectedIndex,
  onSelectMove
}: Readonly<InfoLessonProps>) {
  const text = lesson.intro ? `${lesson.intro}\n\n${lesson.body}` : lesson.body;
  const segments = useMemo(() => parseSanText(text, anchor), [text, anchor]);
  // Segment offset in the text is a unique key; the array index stays the handle
  // a selected move is remembered by.
  const items = useMemo(() => {
    let offset = 0;
    return segments.map((segment, index) => {
      const key = `${segment.kind}:${offset}`;
      offset += segment.kind === 'text' ? segment.text.length : segment.move.san.length;
      return { index, key, segment };
    });
  }, [segments]);

  return (
    <div className="space-y-3.5">
      <p className="whitespace-pre-line leading-6 text-ink">
        {items.map(({ index, key, segment }) =>
          segment.kind === 'text' ? (
            <ReadingText key={key} text={segment.text} />
          ) : (
            <MoveToken
              key={key}
              index={index}
              move={segment.move}
              selected={selectedIndex === index}
              onSelect={onSelectMove}
            />
          )
        )}
      </p>

      <section className="rounded-xl border border-line bg-panel-2 p-3">
        <p className="text-xs font-bold uppercase tracking-wider">Sources</p>
        <ol className="mt-2 space-y-2">
          {lesson.citations.map((citation) => {
            const byline = [citation.author, citation.year]
              .filter((part) => part !== undefined)
              .join(', ');
            return (
              <li key={citation.url} className="text-sm leading-5">
                <a
                  href={citation.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-accent-strong underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
                >
                  <ReadingText text={citation.title} />
                </a>
                {byline.length > 0 && <span className="block text-xs text-muted">{byline}</span>}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
