import { deflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { maskFromPng } from '../src/pieceThemes/pngMask.js';

function crc32(bytes: Readonly<Uint8Array>): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ~crc >>> 0;
}

function chunk(type: string, data: Readonly<Uint8Array>): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

interface PngSpec {
  readonly width: number;
  readonly height: number;
  /** 6 = RGBA, 2 = RGB. */
  readonly colourType: 2 | 6;
  /** Row-major pixels, already flattened to the channel count. */
  readonly pixels: readonly number[];
  readonly bitDepth?: number;
}

function encodePng(spec: Readonly<PngSpec>): Uint8Array {
  const channels = spec.colourType === 6 ? 4 : 3;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(spec.width, 0);
  header.writeUInt32BE(spec.height, 4);
  header[8] = spec.bitDepth ?? 8;
  header[9] = spec.colourType;
  const stride = spec.width * channels;
  const raw = Buffer.alloc((stride + 1) * spec.height);
  for (let y = 0; y < spec.height; y += 1) {
    raw[y * (stride + 1)] = 0;
    for (let x = 0; x < stride; x += 1) {
      raw[y * (stride + 1) + 1 + x] = spec.pixels[y * stride + x] ?? 0;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array())
  ]);
}

/** 4×4 RGBA art with an opaque 2×2 block at (1,1); everything else is clear. */
function rgbaBlock(): Uint8Array {
  const pixels: number[] = [];
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      const ink = x >= 1 && x <= 2 && y >= 1 && y <= 2;
      pixels.push(ink ? 20 : 255, ink ? 20 : 255, ink ? 20 : 255, ink ? 255 : 0);
    }
  }
  return encodePng({ width: 4, height: 4, colourType: 6, pixels });
}

describe('maskFromPng', { tags: ['unit'] }, () => {
  it('reads ink from the alpha channel', () => {
    const mask = maskFromPng(rgbaBlock());

    expect(mask.width).toBe(4);
    expect(mask.height).toBe(4);
    expect(Array.from(mask.data)).toEqual([0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0]);
  });

  it('crops a region, as a sprite sheet cell needs', () => {
    const mask = maskFromPng(rgbaBlock(), { region: { x: 1, y: 1, width: 2, height: 2 } });

    expect(mask.width).toBe(2);
    expect(mask.height).toBe(2);
    expect(Array.from(mask.data)).toEqual([1, 1, 1, 1]);
  });

  it('falls back to the corner colour for opaque art', () => {
    // Grey background with a dark 2×2 block, no alpha channel at all.
    const pixels: number[] = [];
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        const ink = x >= 1 && x <= 2 && y >= 1 && y <= 2;
        pixels.push(ink ? 20 : 200, ink ? 20 : 200, ink ? 20 : 200);
      }
    }
    const mask = maskFromPng(encodePng({ width: 4, height: 4, colourType: 2, pixels }));

    expect(mask.data.reduce((total, value) => total + value, 0)).toBe(4);
  });

  it('takes an explicit key colour instead of the corners', () => {
    // Green screen, one white pixel in the corner and a white 2×2 block.
    const pixels: number[] = [];
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        const ink = (x === 0 && y === 0) || (x >= 2 && x <= 3 && y >= 2 && y <= 3);
        pixels.push(ink ? 255 : 0, 255, ink ? 255 : 0, 255);
      }
    }
    const mask = maskFromPng(encodePng({ width: 4, height: 4, colourType: 6, pixels }), {
      keyColour: [0, 255, 0]
    });

    expect(mask.data.reduce((total, value) => total + value, 0)).toBe(5);
  });

  it('rejects PNGs it cannot read', () => {
    expect(() =>
      maskFromPng(
        encodePng({
          width: 4,
          height: 4,
          colourType: 2,
          pixels: Array.from({ length: 48 }, () => 0),
          bitDepth: 16
        })
      )
    ).toThrow(/Unsupported PNG/u);
  });
});
