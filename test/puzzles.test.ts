import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { zstdCompressSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { FetchLike } from '../src/shared/fetch.js';
import {
  attemptPuzzle,
  parseLichessCsvLine,
  puzzleView,
  toStoredPuzzle,
  type StoredPuzzle
} from '../src/puzzles/core.js';
import { importLichessPuzzles } from '../src/puzzles/import.js';
import { PuzzleInstaller } from '../src/puzzles/install.js';
import { LICHESS_PUZZLE_RELEASE } from '../src/puzzles/release.js';
import { PuzzleService } from '../src/puzzles/service.js';
import { PuzzleStorage } from '../src/puzzles/storage.js';

const SAMPLE =
  '00sHx,q3k1nr/1pp1nQpp/3p4/1P2p3/4P3/B1PP1b2/B5PP/5K2 b k - 0 17,e8d7 a2e6 d7d8 f7f8,1760,80,83,72,mate mateIn2 middlegame short,https://lichess.org/yyznGmXs/black#34,Italian_Game Italian_Game_Classical_Variation,';

function samplePuzzle(): StoredPuzzle {
  const row = parseLichessCsvLine(SAMPLE);
  if (!row) throw new Error('sample row did not parse');
  const puzzle = toStoredPuzzle(row);
  if (!puzzle) throw new Error('sample row did not convert');
  return puzzle;
}

describe('Lichess puzzle rows', () => {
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
});

describe('puzzle attempts', () => {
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

describe('PuzzleStorage', () => {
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
        source: 'builtin'
      };
      storage.insertMany([samplePuzzle(), fork]);

      expect(storage.count()).toBe(2);
      expect(storage.get('00sHx')?.moves).toBe('a2e6 d7d8 f7f8');
      expect(storage.next({ rating: 1700, theme: 'mateIn2' })?.id).toBe('00sHx');
      expect(storage.next({ theme: 'fork' })?.id).toBe('fork-1');
      // No puzzle matches both filters, so the search falls back to any puzzle.
      expect(storage.next({ rating: 900, theme: 'mateIn2' })).not.toBeNull();
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('puzzle import', () => {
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
      writeFileSync(
        file,
        Buffer.concat([skippable, zstdCompressSync(Buffer.from(csv, 'utf8'))])
      );

      const count = await importLichessPuzzles({ file, storage, maxRows: 10, perTheme: 10 });
      expect(count).toBe(2);
      expect(storage.get('00sHx')).not.toBeNull();
      expect(storage.get('00sHy')).not.toBeNull();
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PuzzleInstaller', () => {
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
});

describe('PuzzleService', () => {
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
