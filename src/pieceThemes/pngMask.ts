/**
 * Binary silhouettes from PNG renders — the input the theme fingerprint
 * measures.
 *
 * Node-only (the decoder uses `node:zlib`); a browser would rasterise the same
 * art through a canvas instead. Accepts the PNGs piece themes ship: 8-bit
 * greyscale, RGB, palette, greyscale-alpha and RGBA, plus 1/2/4-bit palettes,
 * not interlaced.
 */
import { inflateSync } from 'node:zlib';

import type { InkTone, PieceMask } from '../shared/themeFingerprint.js';

/** Crop of the image to mask, for sprite sheets that hold several pieces. */
export interface MaskRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PngMaskOptions {
  readonly region?: Readonly<MaskRegion>;
  /** Pixels whose alpha clears this count as ink (default 40). */
  readonly alphaThreshold?: number;
  /** Colour distance from the background that counts as ink (default 60). */
  readonly colourThreshold?: number;
  /** Renderers that paint a key colour instead of transparency (green screen). */
  readonly keyColour?: readonly [number, number, number];
}

interface DecodedPng {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

const CHANNELS_BY_COLOUR_TYPE: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function readUint32(bytes: Readonly<Uint8Array>, offset: number): number {
  return (
    ((bytes[offset] ?? 0) * 0x1000000 +
      ((bytes[offset + 1] ?? 0) << 16) +
      ((bytes[offset + 2] ?? 0) << 8) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function chunkType(bytes: Readonly<Uint8Array>, offset: number): string {
  return String.fromCodePoint(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0
  );
}

function paletteIndex(row: Readonly<Uint8Array>, x: number, depth: number): number {
  const perByte = 8 / depth;
  const byte = row[Math.floor(x / perByte)] ?? 0;
  const shift = 8 - depth * ((x % perByte) + 1);
  return (byte >> shift) & ((1 << depth) - 1);
}

function unfilterRow(
  filter: number,
  row: Readonly<Uint8Array>,
  previous: Readonly<Uint8Array>,
  step: number
): Uint8Array {
  const out = new Uint8Array(row.length);
  for (let index = 0; index < row.length; index += 1) {
    const raw = row[index] ?? 0;
    const left = index >= step ? (out[index - step] ?? 0) : 0;
    const up = previous[index] ?? 0;
    const upLeft = index >= step ? (previous[index - step] ?? 0) : 0;
    let value: number;
    if (filter === 1) value = raw + left;
    else if (filter === 2) value = raw + up;
    else if (filter === 3) value = raw + ((left + up) >> 1);
    else if (filter === 4) {
      const estimate = left + up - upLeft;
      const da = Math.abs(estimate - left);
      const db = Math.abs(estimate - up);
      const dc = Math.abs(estimate - upLeft);
      value = raw + (da <= db && da <= dc ? left : db <= dc ? up : upLeft);
    } else value = raw;
    out[index] = value & 0xff;
  }
  return out;
}

function decodePng(bytes: Readonly<Uint8Array>): DecodedPng {
  let offset = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colourType = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let transparency: Uint8Array | null = null;
  const data: Uint8Array[] = [];

  while (offset + 8 <= bytes.length) {
    const length = readUint32(bytes, offset);
    const type = chunkType(bytes, offset + 4);
    const start = offset + 8;
    if (type === 'IHDR') {
      width = readUint32(bytes, start);
      height = readUint32(bytes, start + 4);
      depth = bytes[start + 8] ?? 0;
      colourType = bytes[start + 9] ?? 0;
      interlace = bytes[start + 12] ?? 0;
    } else if (type === 'PLTE') {
      palette = bytes.subarray(start, start + length);
    } else if (type === 'tRNS') {
      transparency = bytes.subarray(start, start + length);
    } else if (type === 'IDAT') {
      data.push(bytes.subarray(start, start + length));
    } else if (type === 'IEND') break;
    offset = start + length + 4;
  }

  const channels = CHANNELS_BY_COLOUR_TYPE[colourType];
  const subBytePalette = colourType === 3 && (depth === 1 || depth === 2 || depth === 4);
  if ((depth !== 8 && !subBytePalette) || interlace !== 0 || channels === undefined) {
    throw new Error('Unsupported PNG: expected an 8-bit, non-interlaced image.');
  }

  const inflated = inflateSync(Buffer.concat(data.map((part) => Buffer.from(part))));
  const stride = subBytePalette ? Math.ceil((width * depth) / 8) : width * channels;
  const rgba = new Uint8Array(width * height * 4);
  let previous: Uint8Array = new Uint8Array(stride);
  let cursor = 0;

  for (let y = 0; y < height; y += 1) {
    const filter = inflated[cursor] ?? 0;
    cursor += 1;
    const row = unfilterRow(filter, inflated.subarray(cursor, cursor + stride), previous, channels);
    cursor += stride;
    previous = row;

    for (let x = 0; x < width; x += 1) {
      const target = (y * width + x) * 4;
      if (colourType === 6) {
        rgba[target] = row[x * 4] ?? 0;
        rgba[target + 1] = row[x * 4 + 1] ?? 0;
        rgba[target + 2] = row[x * 4 + 2] ?? 0;
        rgba[target + 3] = row[x * 4 + 3] ?? 0;
      } else if (colourType === 2) {
        rgba[target] = row[x * 3] ?? 0;
        rgba[target + 1] = row[x * 3 + 1] ?? 0;
        rgba[target + 2] = row[x * 3 + 2] ?? 0;
        rgba[target + 3] = 255;
      } else if (colourType === 4) {
        const grey = row[x * 2] ?? 0;
        rgba[target] = grey;
        rgba[target + 1] = grey;
        rgba[target + 2] = grey;
        rgba[target + 3] = row[x * 2 + 1] ?? 0;
      } else if (colourType === 0) {
        const grey = row[x] ?? 0;
        rgba[target] = grey;
        rgba[target + 1] = grey;
        rgba[target + 2] = grey;
        rgba[target + 3] = 255;
      } else {
        const index = subBytePalette ? paletteIndex(row, x, depth) : (row[x] ?? 0);
        rgba[target] = palette?.[index * 3] ?? index;
        rgba[target + 1] = palette?.[index * 3 + 1] ?? index;
        rgba[target + 2] = palette?.[index * 3 + 2] ?? index;
        rgba[target + 3] = transparency?.[index] ?? 255;
      }
    }
  }

  return { width, height, rgba };
}

function colourDistance(
  rgba: Readonly<Uint8Array>,
  offset: number,
  colour: readonly [number, number, number]
): number {
  return (
    Math.abs((rgba[offset] ?? 0) - colour[0]) +
    Math.abs((rgba[offset + 1] ?? 0) - colour[1]) +
    Math.abs((rgba[offset + 2] ?? 0) - colour[2])
  );
}

interface InkRules {
  readonly rgba: Readonly<Uint8Array>;
  readonly width: number;
  readonly region: Readonly<MaskRegion>;
  readonly background: readonly [number, number, number] | null;
  readonly alphaThreshold: number;
  readonly colourThreshold: number;
}

function inkRules(bytes: Readonly<Uint8Array>, options: Readonly<PngMaskOptions>): InkRules {
  const { width, height, rgba } = decodePng(bytes);
  const region: Readonly<MaskRegion> = options.region ?? { x: 0, y: 0, width, height };

  let usesAlpha = false;
  for (let y = 0; y < height && !usesAlpha; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((rgba[(y * width + x) * 4 + 3] ?? 255) < 250) {
        usesAlpha = true;
        break;
      }
    }
  }

  return {
    rgba,
    width,
    region,
    background:
      options.keyColour ??
      (usesAlpha ? null : cornerColour(rgba, width, { x: 0, y: 0, width, height })),
    alphaThreshold: options.alphaThreshold ?? 40,
    colourThreshold: options.colourThreshold ?? 60
  };
}

function pixelOffset(rules: Readonly<InkRules>, x: number, y: number): number {
  return ((rules.region.y + y) * rules.width + rules.region.x + x) * 4;
}

function isInk(rules: Readonly<InkRules>, x: number, y: number): boolean {
  const offset = pixelOffset(rules, x, y);
  return rules.background === null
    ? (rules.rgba[offset + 3] ?? 0) > rules.alphaThreshold
    : colourDistance(rules.rgba, offset, rules.background) > rules.colourThreshold;
}

function cornerColour(
  rgba: Readonly<Uint8Array>,
  width: number,
  region: Readonly<MaskRegion>
): [number, number, number] {
  const corners: readonly (readonly [number, number])[] = [
    [region.x, region.y],
    [region.x + region.width - 1, region.y],
    [region.x, region.y + region.height - 1],
    [region.x + region.width - 1, region.y + region.height - 1]
  ];
  let red = 0;
  let green = 0;
  let blue = 0;
  for (const [x, y] of corners) {
    const offset = (y * width + x) * 4;
    red += rgba[offset] ?? 0;
    green += rgba[offset + 1] ?? 0;
    blue += rgba[offset + 2] ?? 0;
  }
  return [
    Math.round(red / corners.length),
    Math.round(green / corners.length),
    Math.round(blue / corners.length)
  ];
}

/**
 * Reduces a PNG render to a binary silhouette. Ink comes from the alpha channel
 * when the image carries one, from `keyColour` when a renderer painted a
 * background instead of transparency, and otherwise from whatever colour the
 * region's corners share.
 */
export function maskFromPng(
  bytes: Readonly<Uint8Array>,
  options: Readonly<PngMaskOptions> = {}
): PieceMask {
  const rules = inkRules(bytes, options);
  const { region } = rules;
  const data = new Uint8Array(region.width * region.height);

  for (let y = 0; y < region.height; y += 1) {
    for (let x = 0; x < region.width; x += 1) {
      if (isInk(rules, x, y)) data[y * region.width + x] = 1;
    }
  }

  return { width: region.width, height: region.height, data };
}

/**
 * The mean colour of a render's ink pixels: the tone the pieces are painted in.
 * Two renders of one silhouette share a fingerprint but differ here when one is
 * a recolour, which is what separates a copy from a colour variant.
 */
export function averageInkTone(
  bytes: Readonly<Uint8Array>,
  options: Readonly<PngMaskOptions> = {}
): InkTone | null {
  const rules = inkRules(bytes, options);
  const { region } = rules;
  let red = 0;
  let green = 0;
  let blue = 0;
  let ink = 0;

  for (let y = 0; y < region.height; y += 1) {
    for (let x = 0; x < region.width; x += 1) {
      if (!isInk(rules, x, y)) continue;
      const offset = pixelOffset(rules, x, y);
      red += rules.rgba[offset] ?? 0;
      green += rules.rgba[offset + 1] ?? 0;
      blue += rules.rgba[offset + 2] ?? 0;
      ink += 1;
    }
  }

  if (ink === 0) return null;
  return {
    red: Math.round(red / ink),
    green: Math.round(green / ink),
    blue: Math.round(blue / ink)
  };
}
