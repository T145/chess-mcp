/**
 * Geometry of the review overlays drawn in the board viewBox: the move badge
 * and the review arrows. Kept away from React so the placement maths can be
 * tested on its own, and away from react-chessboard so the same numbers work
 * for the SVG overlay and for tests that never mount a board.
 */
import { BOARD_CELLS } from '../../../src/shared/layout';

/** The SVG coordinate space every board overlay shares. */
export const BOARD_VIEWBOX = 2048;
const SQUARE_SIZE = BOARD_VIEWBOX / BOARD_CELLS;

/** Chess.com draws the review badge centred at 95% / 5% of the destination square. */
const BADGE_SIZE_RATIO = 0.3;
const BADGE_X_RATIO = 0.95;
const BADGE_Y_RATIO = 0.05;

const SQUARE_NAME = /^[a-h][1-8]$/u;

interface BadgePosition {
  /** Left edge, in CSS pixels. */
  readonly left: number;
  /** Top edge, in CSS pixels. */
  readonly top: number;
  /** Side of the badge, in CSS pixels. */
  readonly size: number;
}

/** A point in the board viewBox. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** How one arrow is proportioned, in fractions of a square. */
export interface ArrowShapeStyle {
  /** How far from the origin square's centre the stem starts. */
  readonly startOffset: number;
  /** How far short of the destination square's centre the tip stops. */
  readonly tipInset: number;
  /** Length of the head, from base to tip. */
  readonly headLength: number;
  /** Half the width of the head's base. */
  readonly headHalfWidth: number;
}

export interface ArrowGeometry {
  /** SVG path for the stem, which stops at the head's base. */
  readonly stem: string;
  /** SVG polygon points for the head. */
  readonly head: string;
  /** Centre of the head's inscribed circle, where a number or badge sits. */
  readonly headCenter: Point;
  /** Diameter of that circle, in board units. */
  readonly headSize: number;
}

function formatPoint(point: Readonly<Point>): string {
  return `${point.x.toFixed(2)},${point.y.toFixed(2)}`;
}

/** The centre of a square in the board viewBox, as react-chessboard places it. */
function squareCenter(orientation: 'white' | 'black', square: string): Point | null {
  if (!SQUARE_NAME.test(square)) return null;
  const file = (square.codePointAt(0) ?? 97) - 97;
  const rank = Number(square[1]) - 1;
  const column = orientation === 'white' ? file : BOARD_CELLS - 1 - file;
  const row = orientation === 'white' ? BOARD_CELLS - 1 - rank : rank;
  return { x: (column + 0.5) * SQUARE_SIZE, y: (row + 0.5) * SQUARE_SIZE };
}

/**
 * A knight is the only piece that changes file and rank by 1 and 2, so the
 * shape can be inferred from the squares alone. Returns the elbow of the L
 * (travelling the two-square leg first), or null for every other move.
 */
function knightElbow(
  fromSquare: string,
  toSquare: string,
  from: Readonly<Point>,
  to: Readonly<Point>
): Point | null {
  if (!SQUARE_NAME.test(fromSquare) || !SQUARE_NAME.test(toSquare)) return null;
  const files = Math.abs((fromSquare.codePointAt(0) ?? 0) - (toSquare.codePointAt(0) ?? 0));
  const ranks = Math.abs((fromSquare.codePointAt(1) ?? 0) - (toSquare.codePointAt(1) ?? 0));
  if (!((files === 1 && ranks === 2) || (files === 2 && ranks === 1))) return null;
  return ranks > files ? { x: from.x, y: to.y } : { x: to.x, y: from.y };
}

/**
 * Build a clean arrow with a stem that stops at the triangle's base. Drawing
 * the head separately avoids react-chessboard's marker/stem overlap. Knight
 * arrows turn at a sharp right angle so they trace the piece's L-shaped path.
 */
export function arrowGeometry(
  orientation: 'white' | 'black',
  fromSquare: string,
  toSquare: string,
  style: Readonly<ArrowShapeStyle>
): ArrowGeometry | null {
  if (fromSquare === toSquare) return null;
  const from = squareCenter(orientation, fromSquare);
  const to = squareCenter(orientation, toSquare);
  if (!from || !to) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.hypot(dx, dy) < 1) return null;

  const elbow = knightElbow(fromSquare, toSquare, from, to);

  // The head always follows the stem's final leg — the short leg of a knight's L.
  const approachX = elbow ? to.x - elbow.x : dx;
  const approachY = elbow ? to.y - elbow.y : dy;
  const approachLength = Math.hypot(approachX, approachY);
  const ux = approachX / approachLength;
  const uy = approachY / approachLength;
  const px = -uy;
  const py = ux;

  // Leave the origin square along the first leg (the long one for a knight).
  const leadX = elbow ? elbow.x - from.x : dx;
  const leadY = elbow ? elbow.y - from.y : dy;
  const leadLength = Math.hypot(leadX, leadY);
  const start = {
    x: from.x + (leadX / leadLength) * SQUARE_SIZE * style.startOffset,
    y: from.y + (leadY / leadLength) * SQUARE_SIZE * style.startOffset
  };
  const tip = {
    x: to.x - ux * SQUARE_SIZE * style.tipInset,
    y: to.y - uy * SQUARE_SIZE * style.tipInset
  };
  const headLength = SQUARE_SIZE * style.headLength;
  const headHalfWidth = SQUARE_SIZE * style.headHalfWidth;
  const base = {
    x: tip.x - ux * headLength,
    y: tip.y - uy * headLength
  };
  const left = { x: base.x + px * headHalfWidth, y: base.y + py * headHalfWidth };
  const right = { x: base.x - px * headHalfWidth, y: base.y - py * headHalfWidth };

  // The inscribed circle of the isosceles head: wide enough for one digit or a
  // small badge, centred one radius along the axis from the base.
  const headRadius =
    (headHalfWidth * headLength) / (headHalfWidth + Math.hypot(headLength, headHalfWidth));

  let stem: string;
  if (elbow) {
    // Sharp right-angle elbow so the arrow traces the piece's L-shaped path.
    stem = `M${formatPoint(start)} L${formatPoint(elbow)} L${formatPoint(base)}`;
  } else {
    stem = `M${formatPoint(start)} L${formatPoint(base)}`;
  }

  return {
    stem,
    head: `${formatPoint(tip)} ${formatPoint(left)} ${formatPoint(right)}`,
    headCenter: { x: base.x + ux * headRadius, y: base.y + uy * headRadius },
    headSize: headRadius * 2
  };
}

/**
 * Where the move badge sits: over the destination square's top-right corner, the
 * way Chess.com draws it, and kept inside the board.
 *
 * The maths runs in device pixels and converts back to CSS, so the circle is
 * rasterised across a whole number of physical pixels at a whole-pixel offset.
 * Otherwise — on a 125% display, say — the badge would be 32.5 px wide, half a
 * pixel off the grid, and its top arc would come out lopsided: a flattened top
 * and a soft bottom. `boardPixels` is the board's CSS width, which `fitSquare`
 * has already fitted to whole device pixels per cell.
 */
export function badgePosition(
  orientation: 'white' | 'black',
  square: string,
  boardPixels: number,
  devicePixelRatio = 1
): BadgePosition | null {
  if (!SQUARE_NAME.test(square) || boardPixels <= 0) return null;

  const ratio = devicePixelRatio > 0 ? devicePixelRatio : 1;
  const cell = (boardPixels * ratio) / BOARD_CELLS;
  const size = Math.max(2, Math.round(cell * BADGE_SIZE_RATIO));
  const file = (square.codePointAt(0) ?? 97) - 97;
  const rank = Number(square[1]) - 1;
  const column = orientation === 'white' ? file : BOARD_CELLS - 1 - file;
  const row = orientation === 'white' ? BOARD_CELLS - 1 - rank : rank;
  const clamp = (value: number): number =>
    Math.round(Math.max(0, Math.min(boardPixels * ratio - size, value)));

  return {
    left: clamp(column * cell + cell * BADGE_X_RATIO - size / 2) / ratio,
    top: clamp(row * cell + cell * BADGE_Y_RATIO - size / 2) / ratio,
    size: size / ratio
  };
}
