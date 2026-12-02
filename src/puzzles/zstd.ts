import { createReadStream } from 'node:fs';
import { Transform, type Readable, type TransformCallback } from 'node:stream';
import { createZstdDecompress } from 'node:zlib';

/** Zstd skippable-frame magic range: 0x184D2A50 through 0x184D2A5F. */
const SKIP_MAGIC_MIN = 0x184d2a50;
const SKIP_MAGIC_MAX = 0x184d2a5f;

/**
 * Lichess' `.zst` begins with a zstd skippable frame, which Node's zstd
 * decompressor rejects as an unknown prefix. Strip leading skippable frames
 * before handing the bytes to zlib.
 */
export function createZstdCsvStream(file: string): Readable {
  return createReadStream(file).pipe(stripZstdSkippableFrames()).pipe(createZstdDecompress());
}

/**
 * A Transform that removes any number of leading zstd skippable frames and then
 * passes the real zstd frame through untouched. It waits for eight bytes before
 * deciding, so it works on the first chunk regardless of how Node splits it.
 */
export function stripZstdSkippableFrames(): Transform {
  let state: 'header' | 'skip' | 'passthrough' = 'header';
  let buffer: Buffer = Buffer.alloc(0);
  let skipRemaining = 0;

  return new Transform({
    transform(chunk: Readonly<Uint8Array>, _encoding, callback: TransformCallback) {
      if (state === 'passthrough') {
        callback(null, chunk);
        return;
      }

      buffer = Buffer.concat([buffer, chunk]);

      for (;;) {
        if (state === 'skip') {
          const take = Math.min(skipRemaining, buffer.length);
          buffer = buffer.subarray(take);
          skipRemaining -= take;
          if (skipRemaining > 0) {
            callback();
            return;
          }
          state = 'header';
        }

        if (state === 'header') {
          if (buffer.length < 8) {
            callback();
            return;
          }

          const magic = buffer.readUInt32LE(0);
          if (magic >= SKIP_MAGIC_MIN && magic <= SKIP_MAGIC_MAX) {
            const total = 8 + buffer.readUInt32LE(4);
            if (buffer.length < total) {
              skipRemaining = total - buffer.length;
              buffer = Buffer.alloc(0);
              state = 'skip';
              callback();
              return;
            }
            buffer = buffer.subarray(total);
            continue;
          }

          state = 'passthrough';
          const output = buffer;
          buffer = Buffer.alloc(0);
          callback(null, output);
          return;
        }
      }
    },
    flush(callback: TransformCallback) {
      if (buffer.length > 0) this.push(buffer);
      callback();
    }
  });
}
