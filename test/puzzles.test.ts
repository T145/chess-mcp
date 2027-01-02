import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { zstdCompressSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

import { describe, expect, it } from 'vitest';

import type { FetchLike } from '../src/shared/fetch.js';
import {
  attemptPuzzle,
  hintFor,
  parseLichessCsvLine,
  puzzleView,
  type StoredPuzzle
} from '../src/puzzles/core.js';
import { importLichessPuzzles } from '../src/puzzles/import.js';
import { PuzzleInstaller } from '../src/puzzles/install.js';
import { LICHESS_PUZZLE_RELEASE } from '../src/puzzles/release.js';
import { PuzzleService } from '../src/puzzles/service.js';
import { PuzzleStorage } from '../src/puzzles/storage.js';
import { createZstdCsvStream } from '../src/puzzles/zstd.js';
import { SAMPLE, samplePuzzle } from './puzzleFixtures.js';

describe('Lichess puzzle rows', { tags: ['integration'] }, () => {
  it('parses a CSV row and rejects the header', () => {
    const row = parseLichessCsvLine(SAMPLE);
    expect(row).not.toBeNull();
    expect(row?.id).toBe('00sHx');
    expect(row?.rating).toBe(1760);
    expect(row?.themes).toContain('mateIn2');
    expect(parseLichessCsvLine('PuzzleId,FEN,Moves,Rating')).toBeNull();
  });

  it('applies the setup move and leaves the solver to move', () => {
    const puzzle = samplePuzzle();
    expect(puzzle.solver).toBe('white');
    expect(puzzle.setupMove).toBe('e8d7');
    expect(puzzle.moves).toBe('a2e6 d7d8 f7f8');
    expect(puzzle.fen).not.toContain(' b ');
  });

  it('exposes the setup move for board highlighting', () => {
    expect(puzzleView(samplePuzzle()).lastMove).toEqual({ from: 'e8', to: 'd7' });
  });

  it('keeps popularity, plays, and solution length in the row and view', () => {
    const row = parseLichessCsvLine(SAMPLE);
    expect(row?.popularity).toBe(83);
    expect(row?.plays).toBe(72);

    const puzzle = samplePuzzle();
    expect(puzzle.popularity).toBe(83);
    expect(puzzle.plays).toBe(72);
    const view = puzzleView(puzzle);
    expect(view.popularity).toBe(83);
    expect(view.plays).toBe(72);
    expect(view.moveCount).toBe(2);
    expect(view.openingTags).toEqual(['Italian_Game', 'Italian_Game_Classical_Variation']);
    expect(view.title).toBeNull();
    expect(view.publishedAt).toBeNull();
    expect(view.imageUrl).toBeNull();
    expect(view.sourceUrl).toBeNull();
  });
});

describe('puzzle hints', { tags: ['integration'] }, () => {
  it('gives a piece hint first, then the destination square', () => {
    const puzzle = samplePuzzle();
    const first = hintFor(puzzle, 0, 1);
    expect(first.level).toBe(1);
    expect(first.from).toBe('a2');
    expect(first.to).toBeUndefined();
    expect(first.text).toContain('bishop');
    expect(first.text).toContain('a2');
    expect(first.text).toContain('mate');
    expect(first.theme).toBe('mate');

    const second = hintFor(puzzle, 0, 2);
    expect(second.level).toBe(2);
    expect(second.from).toBe('a2');
    expect(second.to).toBe('e6');
    expect(second.text).toBe('Move the bishop from a2 to e6.');
  });

  it('rebuilds the position at a later step and clamps the level', () => {
    const puzzle = samplePuzzle();
    const later = hintFor(puzzle, 1, 5);
    expect(later.step).toBe(1);
    expect(later.level).toBe(2);
    expect(later.from).toBe('f7');
    expect(later.to).toBe('f8');
    expect(hintFor(puzzle, 1, 0).level).toBe(1);
  });

  it('cues from the first theme with a written hint and invents nothing for others', () => {
    const cued = hintFor({ ...samplePuzzle(), themes: 'advantage endgame fork' }, 0, 1);
    expect(cued.text).toContain('Look for a fork.');
    expect(cued.theme).toBe('advantage');

    const unknown = hintFor({ ...samplePuzzle(), themes: 'advantage crushing' }, 0, 1);
    expect(unknown.text).not.toContain('Look for a');
    expect(unknown.text).toBe('Move the bishop on a2.');
  });

  it('refuses a step past the solution', () => {
    expect(() => hintFor(samplePuzzle(), 2, 1)).toThrow(RangeError);
  });
});

describe('puzzle attempts', { tags: ['integration'] }, () => {
  it('rejects a wrong move without advancing', () => {
    const result = attemptPuzzle(samplePuzzle(), 'h2h4', 0);
    expect(result.correct).toBe(false);
    expect(result.step).toBe(0);
    expect(result.fen).toBe(samplePuzzle().fen);
  });

  it('accepts the solution move and plays the opponent reply', () => {
    const puzzle = samplePuzzle();
    const first = attemptPuzzle(puzzle, 'a2e6', 0);
    expect(first.correct).toBe(true);
    expect(first.solved).toBe(false);
    expect(first.step).toBe(1);
    expect(first.fen).not.toBe(puzzle.fen);

    const second = attemptPuzzle(puzzle, 'f7f8', 1);
    expect(second.correct).toBe(true);
    expect(second.solved).toBe(true);
    expect(second.step).toBe(2);
  });
});

describe('PuzzleStorage', { tags: ['integration'] }, () => {
  it('stores, filters, and falls back to the whole index', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-puzzles-'));
    const storage = new PuzzleStorage(dir);
    try {
      const fork: StoredPuzzle = {
        id: 'fork-1',
        fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        moves: 'e2e4',
        solver: 'white',
        rating: 900,
        themes: 'fork opening',
        openingTags: 'King_Pawn_Game',
        gameUrl: null,
        setupMove: null,
        source: 'builtin',
        title: null,
        publishedAt: null,
        imageUrl: null,
        sourceUrl: null,
        popularity: 70,
        plays: 120
      };
      storage.insertMany([samplePuzzle(), fork]);

      expect(storage.count()).toBe(2);
      expect(storage.get('00sHx')?.moves).toBe('a2e6 d7d8 f7f8');
      expect(storage.get('00sHx')?.popularity).toBe(83);
      expect(storage.get('00sHx')?.plays).toBe(72);
      expect(storage.get('fork-1')?.popularity).toBe(70);
      expect(storage.get('fork-1')?.plays).toBe(120);
      expect(storage.next({ rating: 1700, theme: 'mateIn2' })?.id).toBe('00sHx');
      expect(storage.next({ theme: 'fork' })?.id).toBe('fork-1');
      // No puzzle matches both filters, so the search falls back to any puzzle.
      expect(storage.next({ rating: 900, theme: 'mateIn2' })).not.toBeNull();

      // Unrated source puzzles (rating 0, e.g. Chess.com) never come from next().
      const unrated: StoredPuzzle = {
        ...fork,
        id: 'chesscom-daily-2027-01-01',
        rating: 0,
        source: 'chesscom'
      };
      storage.insertMany([unrated]);
      for (let index = 0; index < 20; index += 1) {
        expect(storage.next({ rating: 900 })?.id).not.toBe(unrated.id);
        expect(storage.next()?.id).not.toBe(unrated.id);
      }
      expect(storage.get(unrated.id)?.rating).toBe(0);
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves only rated puzzles from next()', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-puzzles-'));
    const storage = new PuzzleStorage(dir);
    try {
      storage.insertMany([
        { ...samplePuzzle(), id: 'unrated-only', rating: 0, source: 'chesscom' }
      ]);
      expect(storage.next()).toBeNull();
      expect(storage.next({ rating: 1200, theme: 'mateIn2' })).toBeNull();
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('puzzle import', { tags: ['integration'] }, () => {
  it('decompresses the CSV, samples rows, and stores them', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-puzzle-import-'));
    const storage = new PuzzleStorage(dir);
    try {
      const header =
        'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate';
      const csv = [header, SAMPLE, SAMPLE.replace('00sHx', '00sHy'), 'broken'].join('\n');
      const file = path.join(dir, 'puzzle.csv.zst');
      // Lichess writes a zstd skippable frame before the real frame; mirror it.
      const skippable = Buffer.from([
        0x50, 0x2a, 0x4d, 0x18, 0x04, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04
      ]);
      writeFileSync(file, Buffer.concat([skippable, zstdCompressSync(Buffer.from(csv, 'utf8'))]));

      const count = await importLichessPuzzles({ file, storage, maxRows: 10, perTheme: 10 });
      expect(count).toBe(2);
      expect(storage.get('00sHx')).not.toBeNull();
      expect(storage.get('00sHy')).not.toBeNull();
      expect(storage.get('00sHx')?.popularity).toBe(83);
      expect(storage.get('00sHx')?.plays).toBe(72);
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps at most one puzzle per primary theme when the cap is one', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-puzzle-import-'));
    const storage = new PuzzleStorage(dir);
    try {
      const header =
        'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate';
      // Two rows share the primary theme "mate"; the third starts with "fork".
      const fork =
        'fork1,rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1,e2e4 e7e5,1200,80,80,100,fork opening short,https://lichess.org/fork1/white,King_Pawn_Game,';
      const csv = [header, SAMPLE, SAMPLE.replace('00sHx', '00sHy'), fork].join('\n');
      const file = path.join(dir, 'puzzle.csv.zst');
      writeFileSync(file, zstdCompressSync(Buffer.from(csv, 'utf8')));

      const count = await importLichessPuzzles({ file, storage, maxRows: 10, perTheme: 1 });
      expect(count).toBe(2);
      expect(storage.get('00sHx')).not.toBeNull();
      expect(storage.get('00sHy')).toBeNull();
      expect(storage.get('fork1')).not.toBeNull();
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function skippableFrame(magic: number, payloadLength: number): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(magic, 0);
  header.writeUInt32LE(payloadLength, 4);
  return Buffer.concat([header, Buffer.alloc(payloadLength, 0x2a)]);
}

async function zstdLines(file: string): Promise<string[]> {
  const collected: string[] = [];
  const reader = createInterface({ input: createZstdCsvStream(file), crlfDelay: Infinity });
  try {
    for await (const line of reader) collected.push(line);
  } finally {
    reader.close();
  }
  return collected;
}

async function zstdBytes(file: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of createZstdCsvStream(file) as AsyncIterable<Buffer>) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

describe('zstd stream', { tags: ['integration'] }, () => {
  it('strips leading skippable frames at both ends of the magic range', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-zstd-'));
    try {
      const csv = 'PuzzleId,FEN,Moves\n00sHx,fen,abc';
      const body = zstdCompressSync(Buffer.from(csv, 'utf8'));
      const frames: readonly [string, Buffer][] = [
        // The first and last magic values in the skippable range, both empty.
        ['lowest magic', skippableFrame(0x184d2a50, 0)],
        ['highest magic', skippableFrame(0x184d2a5f, 0)],
        // A payload larger than one read chunk, so the skip spans several chunks.
        ['payload across chunks', skippableFrame(0x184d2a55, 200_000)],
        // A frame that ends exactly on a read-chunk boundary, leaving nothing
        // buffered, so the reader has to wait for the next chunk's header.
        ['frame filling a chunk', skippableFrame(0x184d2a50, 65_528)],
        // Several frames in a row are all stripped before the real one.
        [
          'two frames',
          Buffer.concat([skippableFrame(0x184d2a51, 3), skippableFrame(0x184d2a52, 1)])
        ]
      ];

      const outputs = await Promise.all(
        frames.map(([name, frame]) => {
          const file = path.join(dir, `${name.replaceAll(' ', '-')}.zst`);
          writeFileSync(file, Buffer.concat([frame, body]));
          return zstdLines(file);
        })
      );

      for (const output of outputs) {
        expect(output).toEqual(['PuzzleId,FEN,Moves', '00sHx,fen,abc']);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('passes a large payload through after the prefix is stripped', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-zstd-'));
    try {
      // 200 KB of incompressible bytes spans several read chunks, so every
      // chunk after the prefix has to be handed on untouched.
      const payload = randomBytes(200_000);
      const file = path.join(dir, 'large.zst');
      writeFileSync(
        file,
        Buffer.concat([skippableFrame(0x184d2a50, 0), zstdCompressSync(payload)])
      );

      const decompressed = await zstdBytes(file);
      expect(decompressed.equals(payload)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('hands a prefix that is not a skippable frame to the decompressor', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-zstd-'));
    try {
      const file = path.join(dir, 'plain.zst');
      // Eight zero bytes sit below the skippable magic range, so they reach
      // zlib, which rejects them instead of silently dropping the frame.
      writeFileSync(file, Buffer.concat([Buffer.alloc(8), zstdCompressSync(Buffer.from('x'))]));

      await expect(zstdBytes(file)).rejects.toThrow(/unknown|invalid|frame/iu);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PuzzleInstaller', { tags: ['integration'] }, () => {
  it('streams a download, records its digest, and reports installed', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-puzzle-install-'));
    try {
      const bytes = Buffer.from('fake puzzle export');
      const fetchImpl: FetchLike = () =>
        Promise.resolve({
          ok: true,
          status: 200,
          body: new Response(bytes).body,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
          text: () => Promise.resolve('')
        });
      const release = {
        ...LICHESS_PUZZLE_RELEASE,
        url: 'https://example.com/puzzle.csv.zst',
        minBytes: 5
      };
      const installer = new PuzzleInstaller({ dataDir: dir, release, fetchImpl });

      expect(installer.isInstalled()).toBe(false);
      await installer.install();
      expect(installer.isInstalled()).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts a file exactly at the release minimum size and rejects it above', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-puzzle-install-'));
    try {
      const bytes = Buffer.from('fake puzzle export');
      const fetchImpl: FetchLike = () =>
        Promise.resolve({
          ok: true,
          status: 200,
          body: new Response(bytes).body,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
          text: () => Promise.resolve('')
        });
      const release = {
        ...LICHESS_PUZZLE_RELEASE,
        url: 'https://example.com/puzzle.csv.zst',
        minBytes: bytes.length
      };
      const installer = new PuzzleInstaller({ dataDir: dir, release, fetchImpl });
      await installer.install();

      // The minimum is inclusive: a file of exactly minBytes bytes is installed.
      expect(installer.isInstalled()).toBe(true);

      // One byte more than the download ever held is a minimum the file does not meet.
      const stricter = new PuzzleInstaller({
        dataDir: dir,
        release: { ...release, minBytes: bytes.length + 1 },
        fetchImpl
      });
      expect(stricter.isInstalled()).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** A temporary data directory for the ranged-download tests. */
function rangedTempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-puzzle-ranged-'));
}

/** A deterministic payload whose bytes identify their own offset. */
function rangedPayload(size: number): Buffer {
  return Buffer.from(Array.from({ length: size }, (_unused, index) => index % 251));
}

interface FakeServer {
  readonly fetchImpl: FetchLike;
  readonly ranges: string[];
  readonly requests: string[];
}

function fakeHeaders(entries: Readonly<Record<string, string>>) {
  return { get: (name: string): string | null => entries[name.toLowerCase()] ?? null };
}

function fakeResponse(status: number, slice: Readonly<Buffer>) {
  return {
    ok: true,
    status,
    body: new Response(slice).body,
    headers: fakeHeaders({ 'content-length': String(slice.length) }),
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    text: () => Promise.resolve('')
  };
}

/**
 * Serve a release the way database.lichess.org does: a HEAD probe with size,
 * ETag, and range support, then byte ranges. `honorRanges: false` models a
 * mirror that advertises ranges and then answers 200 with the whole file.
 */
function fakeServer(
  body: Readonly<Buffer>,
  options: Readonly<{ honorRanges?: boolean; etag?: string }> = {}
): FakeServer {
  const honorRanges = options.honorRanges ?? true;
  const etag = options.etag ?? '"v1"';
  const ranges: string[] = [];
  const requests: string[] = [];

  const fetchImpl: FetchLike = (_url, init) => {
    if (init?.method === 'HEAD') {
      requests.push('HEAD');
      return Promise.resolve({
        ok: true,
        status: 200,
        body: null,
        headers: fakeHeaders({
          'content-length': String(body.length),
          etag,
          'last-modified': 'Tue, 01 Dec 2026 20:55:29 GMT',
          'accept-ranges': 'bytes'
        }),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
        text: () => Promise.resolve('')
      });
    }

    const range = init?.headers?.range ?? null;
    requests.push(range ?? 'GET');
    if (range === null) return Promise.resolve(fakeResponse(200, body));
    ranges.push(range);
    if (!honorRanges) return Promise.resolve(fakeResponse(200, body));

    const match = /^bytes=(\d+)-(\d+)$/u.exec(range);
    if (match === null) throw new Error(`unexpected range: ${range}`);
    const start = Number(match[1]);
    const end = Number(match[2]);
    return Promise.resolve(fakeResponse(206, body.subarray(start, end + 1)));
  };

  return { fetchImpl, ranges, requests };
}

describe('PuzzleInstaller ranged download', { tags: ['integration'] }, () => {
  const release = {
    ...LICHESS_PUZZLE_RELEASE,
    url: 'https://example.com/puzzle.csv.zst',
    minBytes: 1
  };

  /** The plan a previous run would have written for the release it fetched. */
  function writePlan(dir: string, etag: string, bytes: number): void {
    writeFileSync(
      path.join(dir, 'puzzles', 'lichess', 'download.partial.json'),
      JSON.stringify({
        url: release.url,
        etag,
        lastModified: 'Tue, 01 Dec 2026 20:55:29 GMT',
        bytes,
        parts: 4
      }),
      'utf8'
    );
  }

  it('splits the release across connections and reassembles it in order', async () => {
    const dir = rangedTempDir();
    try {
      const body = rangedPayload(1000);
      const server = fakeServer(body);
      const installer = new PuzzleInstaller({
        dataDir: dir,
        release,
        fetchImpl: server.fetchImpl,
        connections: 4
      });

      await installer.install();

      expect(server.ranges).toEqual([
        'bytes=0-249',
        'bytes=250-499',
        'bytes=500-749',
        'bytes=750-999'
      ]);
      expect(readFileSync(installer.filePath).equals(body)).toBe(true);
      expect(installer.isInstalled()).toBe(true);

      const manifest = JSON.parse(readFileSync(installer.manifestPath, 'utf8')) as {
        bytes: number;
        sha256: string;
      };
      expect(manifest.bytes).toBe(body.length);
      expect(manifest.sha256).toBe(createHash('sha256').update(body).digest('hex'));

      // Parts and the plan are gone once the file is in place.
      expect(readdirSync(installer.directory).toSorted()).toEqual(
        [LICHESS_PUZZLE_RELEASE.file, 'install.json'].toSorted()
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resumes the parts already on disk instead of starting over', async () => {
    const dir = rangedTempDir();
    try {
      const body = rangedPayload(1000);
      const server = fakeServer(body);
      const installer = new PuzzleInstaller({
        dataDir: dir,
        release,
        fetchImpl: server.fetchImpl,
        connections: 4
      });
      mkdirSync(installer.directory, { recursive: true });

      // Two segments landed before the previous run stopped.
      writeFileSync(`${installer.filePath}.part0`, body.subarray(0, 250));
      writeFileSync(`${installer.filePath}.part2`, body.subarray(500, 750));
      writePlan(dir, '"v1"', body.length);

      await installer.install();

      // Only the missing segments were requested.
      expect(server.ranges.toSorted()).toEqual(['bytes=250-499', 'bytes=750-999']);
      expect(readFileSync(installer.filePath).equals(body)).toBe(true);
      expect(installer.isInstalled()).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('starts over when the release changed on the server', async () => {
    const dir = rangedTempDir();
    try {
      const body = rangedPayload(1000);
      const server = fakeServer(body, { etag: '"v2"' });
      const installer = new PuzzleInstaller({
        dataDir: dir,
        release,
        fetchImpl: server.fetchImpl,
        connections: 4
      });
      mkdirSync(installer.directory, { recursive: true });

      // Stale bytes from yesterday's export, with the validators that fetched them.
      writeFileSync(`${installer.filePath}.part0`, Buffer.alloc(250, 0xff));
      writePlan(dir, '"v1"', body.length);

      await installer.install();

      // Every segment was fetched again, so the stale part never reached the file.
      expect(server.ranges).toHaveLength(4);
      expect(readFileSync(installer.filePath).equals(body)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('falls back to one stream when the server ignores byte ranges', async () => {
    const dir = rangedTempDir();
    try {
      const body = rangedPayload(1000);
      const server = fakeServer(body, { honorRanges: false });
      const logs: string[] = [];
      const installer = new PuzzleInstaller({
        dataDir: dir,
        release,
        fetchImpl: server.fetchImpl,
        connections: 4,
        log: (message) => {
          logs.push(message);
        }
      });

      await installer.install();

      expect(readFileSync(installer.filePath).equals(body)).toBe(true);
      expect(logs.some((line) => line.includes('ignored byte ranges'))).toBe(true);
      // HEAD, then the whole-file stream.
      expect(server.requests.at(-1)).toBe('GET');
      expect(installer.isInstalled()).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports progress against the real size', async () => {
    const dir = rangedTempDir();
    try {
      const body = rangedPayload(1000);
      const progress: { receivedBytes: number; totalBytes: number; percent: number | null }[] = [];
      const installer = new PuzzleInstaller({
        dataDir: dir,
        release,
        fetchImpl: fakeServer(body).fetchImpl,
        connections: 2,
        onProgress: (entry) => {
          progress.push({ ...entry });
        }
      });

      await installer.install();

      expect(progress.at(-1)?.totalBytes).toBe(body.length);
      expect(progress.at(-1)?.percent).toBe(100);
      expect(progress.every((entry) => entry.totalBytes === body.length)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PuzzleService', { tags: ['integration'] }, () => {
  it('imports a preinstalled export and serves/checks puzzles', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-puzzle-service-'));
    let service: PuzzleService | null = null;
    try {
      const header =
        'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate';
      const csv = [header, SAMPLE, SAMPLE.replace('00sHx', '00sHy')].join('\n');
      const compressed = zstdCompressSync(Buffer.from(csv, 'utf8'));
      const release = {
        ...LICHESS_PUZZLE_RELEASE,
        url: 'https://example.com/test.csv.zst',
        file: 'test.csv.zst',
        minBytes: 5
      };
      const installer = new PuzzleInstaller({ dataDir: dir, release });
      mkdirSync(installer.directory, { recursive: true });
      writeFileSync(installer.filePath, compressed);
      writeFileSync(
        installer.manifestPath,
        JSON.stringify({
          sourceUrl: release.sourceUrl,
          license: release.license,
          bytes: compressed.length,
          sha256: '0'.repeat(64),
          installedAt: 0
        })
      );

      const storage = new PuzzleStorage(dir);
      service = new PuzzleService({ dataDir: dir, installer, storage, enabled: true });
      await service.ensure();

      expect(service.count()).toBe(2);
      const view = service.next({});
      expect(view).not.toBeNull();
      if (!view) throw new Error('no puzzle was served');
      expect(service.attempt(view.id, 'a2e6', 0).correct).toBe(true);
    } finally {
      service?.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('puzzle step bounds', { tags: ['unit'] }, () => {
  it('refuses the step whose solution move does not exist', () => {
    // Two plies — the solver's move and the reply — so step 1 has no move, and
    // the guard has to reject it rather than read past the end of the list.
    const puzzle: StoredPuzzle = {
      id: 'even',
      fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1',
      moves: 'e1e2 e8e7',
      solver: 'white',
      rating: 1500,
      themes: '',
      openingTags: '',
      gameUrl: null,
      setupMove: null,
      source: 'test',
      title: null,
      publishedAt: null,
      imageUrl: null,
      sourceUrl: null,
      popularity: 0,
      plays: 0
    };

    expect(() => attemptPuzzle(puzzle, 'a2a3', 1)).toThrow(RangeError);
  });
});
