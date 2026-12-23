/**
 * Shape fingerprints for piece themes.
 *
 * The art of a theme is reduced to binary silhouettes — colour is ignored, so a
 * recolour keeps its fingerprint — resampled to a small grid and measured as
 * per-band extents and fill. Each piece yields a short hex code, and the piece
 * codes fold into one theme "uniqueness code": equal codes mean equal
 * silhouettes, and {@link fingerprintSimilarity} orders themes that merely look
 * alike (1 = identical, 0 = nothing in common).
 */

/** A binary silhouette: one byte per pixel, 1 where the piece has ink. */
export interface PieceMask {
  readonly width: number;
  readonly height: number;
  /** Row-major coverage, `width * height` bytes of 0 or 1. */
  readonly data: Readonly<Uint8Array>;
}

/** Grid the silhouette is resampled to before it is measured. */
export const FINGERPRINT_GRID = 16;

/** Horizontal bands a silhouette is measured in. */
export const FINGERPRINT_BANDS = 8;

/**
 * Similarity at or above which two themes count as the same art. Copies score
 * 0.99 and up, a re-render or recolour of the same shapes lands near 0.95, and
 * merely similar sets (two Staunton designs, say) stay at 0.92 or below.
 */
export const DUPLICATE_SIMILARITY = 0.95;

/** One piece: its measured vector, the silhouette behind it, and its hex code. */
export interface PieceFingerprint {
  /** `FINGERPRINT_BANDS * 3` hex digits, one per quantised measurement. */
  readonly code: string;
  /** The same measurements as numbers 0..15, in band order. */
  readonly vector: readonly number[];
  /** The normalised `grid` × `grid` silhouette the measurements come from. */
  readonly silhouette: Readonly<Uint8Array>;
}

export interface ThemeFingerprint {
  /** Uniqueness code: equal codes mean equal silhouettes on every piece. */
  readonly code: string;
  readonly pieces: Readonly<Record<string, PieceFingerprint>>;
}

/**
 * The mean colour of a theme's ink, 0-255 a channel. Silhouettes ignore colour
 * by design, so this is what tells a copy (same shapes, same tone) from a
 * colour variant (same shapes, another tone).
 */
export interface InkTone {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
}

/**
 * Tone distance up to which two themes count as the same colour. Renders of one
 * design differ by a few units; a recolour lands dozens of units away.
 */
export const COPY_TONE_DISTANCE = 60;

/** Distance between two ink tones: the channel that differs most. */
export function inkToneDistance(a: Readonly<InkTone>, b: Readonly<InkTone>): number {
  return Math.max(Math.abs(a.red - b.red), Math.abs(a.green - b.green), Math.abs(a.blue - b.blue));
}

/** A theme with the two things that identify its art: shape and ink tone. */
export interface ThemeArt {
  readonly id: string;
  readonly fingerprint: ThemeFingerprint;
  readonly tone: InkTone;
}

/**
 * Themes sharing one silhouette, split by what they are: `copies` repeat the
 * art in the same colour and should retire, `recolours` repeat the shapes in
 * another colour and belong to the keep as colour variants.
 */
export interface ArtGroup {
  /** The theme the group takes its name from: the first of them, in caller order. */
  readonly keep: string;
  readonly copies: readonly string[];
  readonly recolours: readonly string[];
}

export interface ArtMatchOptions {
  readonly similarity?: number;
  readonly toneDistance?: number;
}

interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function inkBounds(mask: Readonly<PieceMask>): Bounds | null {
  let minX = mask.width;
  let minY = mask.height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < mask.height; y += 1) {
    for (let x = 0; x < mask.width; x += 1) {
      if (mask.data[y * mask.width + x] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  return maxX < 0 ? null : { minX, minY, maxX, maxY };
}

/** True when at least half of the [left, right) × [top, bottom) box is ink. */
function boxCovered(
  mask: Readonly<PieceMask>,
  left: number,
  top: number,
  right: number,
  bottom: number
): boolean {
  let covered = 0;
  let area = 0;

  for (let y = Math.floor(top); y < Math.ceil(bottom); y += 1) {
    const weightY = Math.min(y + 1, bottom) - Math.max(y, top);
    if (weightY <= 0) continue;
    for (let x = Math.floor(left); x < Math.ceil(right); x += 1) {
      const weightX = Math.min(x + 1, right) - Math.max(x, left);
      if (weightX <= 0) continue;
      const weight = weightX * weightY;
      area += weight;
      if (mask.data[y * mask.width + x] === 1) covered += weight;
    }
  }

  return area > 0 && covered / area >= 0.5;
}

/**
 * Resamples the ink of a mask into a `grid` × `grid` silhouette spanning its
 * own bounding box, so scale and padding in the source art do not matter. A
 * cell is ink when at least half of its source area is covered.
 */
export function normaliseMask(mask: Readonly<PieceMask>, grid = FINGERPRINT_GRID): Uint8Array {
  const out = new Uint8Array(grid * grid);
  const bounds = inkBounds(mask);
  if (bounds === null) return out;

  const spanX = bounds.maxX - bounds.minX + 1;
  const spanY = bounds.maxY - bounds.minY + 1;

  for (let cellY = 0; cellY < grid; cellY += 1) {
    const top = bounds.minY + (cellY * spanY) / grid;
    const bottom = bounds.minY + ((cellY + 1) * spanY) / grid;
    for (let cellX = 0; cellX < grid; cellX += 1) {
      const left = bounds.minX + (cellX * spanX) / grid;
      const right = bounds.minX + ((cellX + 1) * spanX) / grid;
      if (boxCovered(mask, left, top, right, bottom)) out[cellY * grid + cellX] = 1;
    }
  }

  return out;
}

/** Quantises a 0..1 measurement to a 0..15 nibble. */
function nibble(value: number): number {
  return Math.max(0, Math.min(15, Math.round(value * 15)));
}

/**
 * Measures one piece: per horizontal band, where the silhouette starts and
 * ends and how much of the band it fills. The left and right edges tell a
 * knight's facing or a rook's crenels apart; the fill separates solid shapes
 * from skeletons.
 */
export function fingerprintMask(
  mask: Readonly<PieceMask>,
  grid = FINGERPRINT_GRID
): PieceFingerprint {
  const silhouette = normaliseMask(mask, grid);
  const rowsPerBand = Math.max(1, Math.floor(grid / FINGERPRINT_BANDS));
  const vector: number[] = [];

  for (let band = 0; band < FINGERPRINT_BANDS; band += 1) {
    const firstRow = Math.min(grid - 1, band * rowsPerBand);
    const lastRow = Math.min(grid, firstRow + rowsPerBand);
    let left = -1;
    let right = -1;
    let filled = 0;

    for (let y = firstRow; y < lastRow; y += 1) {
      for (let x = 0; x < grid; x += 1) {
        if (silhouette[y * grid + x] === 0) continue;
        filled += 1;
        if (left < 0 || x < left) left = x;
        if (x > right) right = x;
      }
    }

    const cellsPerBand = rowsPerBand * grid;
    if (left < 0) {
      vector.push(0, 0, 0);
    } else {
      vector.push(
        nibble(left / (grid - 1)),
        nibble(right / (grid - 1)),
        nibble(filled / cellsPerBand)
      );
    }
  }

  return {
    code: vector.map((value) => value.toString(16)).join(''),
    vector,
    silhouette
  };
}

/** 32-bit FNV-1a, seeded so two passes give independent halves of the code. */
function fnv1a(text: string, seed: number): number {
  let hash = seed;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.codePointAt(index) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function digest(text: string): string {
  const high = fnv1a(text, 0x811c9dc5).toString(16).padStart(8, '0');
  const low = fnv1a(text, 0x00000101).toString(16).padStart(8, '0');
  const hex = high + low;
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

/** Fingerprints every piece of a theme and folds them into one uniqueness code. */
export function fingerprintTheme(masks: Readonly<Record<string, PieceMask>>): ThemeFingerprint {
  const pieces: Record<string, PieceFingerprint> = {};
  const keys = Object.keys(masks).toSorted();

  for (const key of keys) {
    const mask = masks[key];
    if (mask === undefined) continue;
    pieces[key] = fingerprintMask(mask);
  }

  const folded = keys
    .filter((key) => pieces[key] !== undefined)
    .map((key) => `${key}=${pieces[key]?.code ?? ''}`)
    .join('\n');

  return { code: digest(folded), pieces };
}

/** Intersection over union of two silhouettes, 1 when they match exactly. */
function silhouetteSimilarity(a: Readonly<Uint8Array>, b: Readonly<Uint8Array>): number {
  const length = Math.min(a.length, b.length);
  if (length === 0) return 0;

  let overlap = 0;
  let union = 0;
  for (let index = 0; index < length; index += 1) {
    const left = a[index] === 1;
    const right = b[index] === 1;
    if (left || right) union += 1;
    if (left && right) overlap += 1;
  }
  return union === 0 ? 0 : overlap / union;
}

/**
 * How alike two themes are, 0..1: the mean intersection-over-union of the
 * silhouettes of every piece the themes share. Themes with no piece in common
 * score 0, and identical art scores 1.
 */
export function fingerprintSimilarity(
  a: Readonly<ThemeFingerprint>,
  b: Readonly<ThemeFingerprint>
): number {
  const shared = Object.keys(a.pieces).filter((key) => b.pieces[key] !== undefined);
  if (shared.length === 0) return 0;

  let total = 0;
  for (const key of shared) {
    const left = a.pieces[key];
    const right = b.pieces[key];
    if (left === undefined || right === undefined) continue;
    total += silhouetteSimilarity(left.silhouette, right.silhouette);
  }
  return total / shared.length;
}

/**
 * Sorts themes into the sets they repeat, the caller's order deciding which one
 * survives (list Lichess before ShareChess and Lichess wins). A theme joins the
 * group of the theme it looks most like, so a recolour of a recolour lands in
 * the family of the original; within the group, a tone within
 * {@link COPY_TONE_DISTANCE} of the theme it matched makes it a copy, and any
 * further apart a recolour.
 */
export function classifyThemeArt(
  art: readonly Readonly<ThemeArt>[],
  options: Readonly<ArtMatchOptions> = {}
): ArtGroup[] {
  const similarity = options.similarity ?? DUPLICATE_SIMILARITY;
  const toneLimit = options.toneDistance ?? COPY_TONE_DISTANCE;
  const groups: { keep: string; members: ThemeArt[]; copies: string[]; recolours: string[] }[] = [];

  for (const theme of art) {
    let match: { group: (typeof groups)[number]; theme: ThemeArt; score: number } | null = null;
    for (const group of groups) {
      for (const member of group.members) {
        const score = fingerprintSimilarity(member.fingerprint, theme.fingerprint);
        if (score >= similarity && (match === null || score > match.score)) {
          match = { group, theme: member, score };
        }
      }
    }

    if (match === null) {
      groups.push({ keep: theme.id, members: [theme], copies: [], recolours: [] });
      continue;
    }

    match.group.members.push(theme);
    const gap = inkToneDistance(match.theme.tone, theme.tone);
    if (gap <= toneLimit) match.group.copies.push(theme.id);
    else match.group.recolours.push(theme.id);
  }

  return groups
    .filter((group) => group.copies.length > 0 || group.recolours.length > 0)
    .map((group) => ({ keep: group.keep, copies: group.copies, recolours: group.recolours }));
}
