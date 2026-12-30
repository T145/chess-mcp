import { BOARD_CELLS } from '../../../src/shared/layout';
import type { ArrowTone, BoardArrow } from '../lib/boardArrows';
import { arrowGeometry, BOARD_VIEWBOX, type ArrowShapeStyle } from '../lib/boardGeometry';
import { QUALITY_STYLES } from '../lib/review';

const SQUARE_SIZE = BOARD_VIEWBOX / BOARD_CELLS;

interface ArrowToneStyle extends ArrowShapeStyle {
  /** Opaque colour; the tone's transparency is applied once on the arrow group. */
  readonly color: string;
  readonly opacity: number;
  /** Stem width, in fractions of a square. */
  readonly stemWidth: number;
}

const TONE_STYLES: Record<ArrowTone, ArrowToneStyle> = {
  best: {
    // The best badge's green, lightened, with the best icon in its head.
    color: 'rgb(151, 189, 77)',
    opacity: 0.7,
    stemWidth: 0.16,
    startOffset: 0.3,
    tipInset: 0.1,
    headLength: 0.36,
    headHalfWidth: 0.26
  },
  book: {
    color: 'rgb(213, 164, 125)',
    opacity: 0.92,
    stemWidth: 0.2,
    startOffset: 0.3,
    tipInset: 0.1,
    headLength: 0.36,
    headHalfWidth: 0.26
  },
  enabled: {
    // Yellow: a move the played move switched on (castling, a piece freeing itself).
    color: 'rgb(247, 192, 69)',
    opacity: 0.88,
    stemWidth: 0.14,
    startOffset: 0.32,
    tipInset: 0.12,
    headLength: 0.28,
    headHalfWidth: 0.2
  },
  fork: {
    // Yellow, unnumbered: the moved piece pointing at each piece it forked.
    color: 'rgb(247, 192, 69)',
    opacity: 0.88,
    stemWidth: 0.13,
    startOffset: 0.32,
    tipInset: 0.13,
    headLength: 0.27,
    headHalfWidth: 0.19
  }
};

interface BoardArrowsProps {
  readonly arrows: readonly BoardArrow[];
  readonly orientation: 'white' | 'black';
}

/**
 * The review arrows layer over the board. Each arrow is a clean stem that stops
 * at its head's base, and the head can carry the best badge's icon so the reason
 * for the arrow is readable at a glance.
 */
export function BoardArrows({ arrows, orientation }: Readonly<BoardArrowsProps>) {
  const drawn = arrows.flatMap((arrow, index) => {
    const style = TONE_STYLES[arrow.tone];
    const shape = arrowGeometry(orientation, arrow.from, arrow.to, style);
    return shape ? [{ arrow, index, style, shape }] : [];
  });
  if (drawn.length === 0) return null;

  return (
    <svg
      viewBox={`0 0 ${BOARD_VIEWBOX} ${BOARD_VIEWBOX}`}
      className="pointer-events-none absolute inset-0 z-30 h-full w-full"
      aria-hidden="true"
    >
      {drawn.map(({ arrow, index, style, shape }) => (
        <g
          key={`${arrow.tone}-${arrow.from}-${arrow.to}-${index}`}
          data-arrow-tone={arrow.tone}
          data-arrow-from={arrow.from}
          data-arrow-to={arrow.to}
        >
          {/* Opaque stem and head inside one opacity group: overlapping strokes
              at their join composite once instead of leaving a seam. */}
          <g data-arrow-shape opacity={style.opacity}>
            <path
              d={shape.stem}
              fill="none"
              stroke={style.color}
              strokeWidth={SQUARE_SIZE * style.stemWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <polygon
              points={shape.head}
              fill={style.color}
              stroke={style.color}
              strokeWidth={SQUARE_SIZE * 0.04}
              strokeLinejoin="round"
            />
          </g>
          {arrow.badge && (
            // Just the badge's icon (the star), not its whole circular plate.
            <text
              x={shape.headCenter.x}
              y={shape.headCenter.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={shape.headSize * 0.92}
              fontWeight={700}
              fill="#ffffff"
              stroke="rgba(13, 16, 20, 0.35)"
              strokeWidth={shape.headSize * 0.03}
              paintOrder="stroke"
            >
              {QUALITY_STYLES[arrow.badge].symbol || '★'}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
