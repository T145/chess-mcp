import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GameStorage, resolveDataDir } from '../src/storage.js';
import { parseSnapshot } from '../src/gameSnapshot.js';
import { openDatabase, type SqliteDatabase } from '../src/database.js';
import { GameStore } from '../src/store.js';

const createdDirs: string[] = [];
const closers: Array<{ dispose?: () => void; close?: () => void }> = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-test-'));
  createdDirs.push(dir);
  return dir;
}

function track<T extends { dispose?: () => void; close?: () => void }>(value: T): T {
  closers.push(value);
  return value;
}

function gameStore(dir: string, autoTick = true): GameStore {
  return track(new GameStore({ dataDir: dir, autoTick }));
}

function storage(dir: string): GameStorage {
  return track(new GameStorage(dir));
}

function sqlite(dir: string): SqliteDatabase {
  const db = openDatabase(dir);
  closers.push({
    close: () => {
      if (db.open) db.close();
    }
  });
  return db;
}

interface CapturedWarnings {
  readonly messages: string[];
  readonly causes: unknown[];
  readonly restore: () => void;
}

/**
 * Collect the warnings the store emits when it skips something it cannot read.
 * The skip is the behaviour under test, so those warnings are asserted here
 * instead of being left to scroll past in the runner's stderr.
 */
function captureWarnings(): CapturedWarnings {
  const messages: string[] = [];
  const causes: unknown[] = [];
  const spy = vi.spyOn(console, 'warn').mockImplementation((message: unknown, cause?: unknown) => {
    messages.push(String(message));
    if (cause !== undefined) causes.push(cause);
  });
  return {
    messages,
    causes,
    restore: () => {
      spy.mockRestore();
    }
  };
}

afterEach(() => {
  for (const value of closers.splice(0)) {
    try {
      if (value.dispose) value.dispose();
      else value.close?.();
    } catch {
      // Already closed by the test.
    }
  }
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveDataDir', { tags: ['integration'] }, () => {
  it('uses the Saved Games folder on Windows', () => {
    const dir = resolveDataDir({
      platform: 'win32',
      homedir: 'C:\\Users\\alice',
      env: {}
    });
    expect(dir).toBe(path.join('C:\\Users\\alice', 'Saved Games', 'chess-mcp'));
  });

  it('uses Application Support on macOS', () => {
    const dir = resolveDataDir({
      platform: 'darwin',
      homedir: '/Users/alice',
      env: {}
    });
    expect(dir).toBe(path.join('/Users/alice', 'Library', 'Application Support', 'chess-mcp'));
  });

  it('uses the XDG data directory on Linux', () => {
    const fallback = resolveDataDir({
      platform: 'linux',
      homedir: '/home/alice',
      env: {}
    });
    expect(fallback).toBe(path.join('/home/alice', '.local', 'share', 'chess-mcp'));

    const xdg = resolveDataDir({
      platform: 'linux',
      homedir: '/home/alice',
      env: { XDG_DATA_HOME: '/data' }
    });
    expect(xdg).toBe(path.join(path.resolve('/data'), 'chess-mcp'));
  });

  it('honors CHESS_MCP_DATA_DIR on every platform', () => {
    const dir = resolveDataDir({
      platform: 'win32',
      homedir: 'C:\\Users\\alice',
      env: { CHESS_MCP_DATA_DIR: 'custom-saves' }
    });
    expect(dir).toBe(path.resolve('custom-saves'));
  });
});

describe('GameStorage', { tags: ['integration'] }, () => {
  it('saves, reloads, and removes games in SQLite', () => {
    const dir = tempDir();
    const store = gameStore(dir);
    const created = store.create({ as: 'white', name: 'Alice', kind: 'human' });
    const joined = store.join(created.game.id, 'black', 'Bob', 'human');
    store.move(created.game.id, 'e4', created.token ?? '', 'King pawn, eyes d5');

    expect(existsSync(path.join(dir, 'chess-mcp.db'))).toBe(true);

    const reloaded = gameStore(dir);
    const game = reloaded.getPublic(created.game.id);
    expect(game.moves.map((move) => move.san)).toEqual(['e4']);
    // Notes are saved with the move but stay hidden while the game is live.
    expect(game.moves[0]?.note).toBeUndefined();
    expect(game.pgn).not.toContain('King pawn');
    expect(reloaded.get(created.game.id).toSnapshot().moves[0]?.note).toBe('King pawn, eyes d5');
    expect(game.seats).toEqual({
      white: { kind: 'human', name: 'Alice' },
      black: { kind: 'human', name: 'Bob' }
    });

    // Original seat tokens still authorize moves after a restart.
    reloaded.move(created.game.id, 'e5', joined.token);
    expect(reloaded.getPublic(created.game.id).moves.map((move) => move.san)).toEqual(['e4', 'e5']);

    reloaded.delete(created.game.id);
    expect(storage(dir).load()).toEqual([]);
    expect(gameStore(dir).list()).toEqual([]);
  });

  it('persists seat ratings from imported games and rejects non-positive ones', () => {
    const dir = tempDir();
    const store = gameStore(dir);
    const imported = store.importGame({
      white: 'Alice',
      black: 'Bob',
      moves: ['e4', 'e5'],
      result: '1-0',
      whiteRating: 2300,
      blackRating: 2450
    });
    const gameId = imported?.id ?? '';
    expect(imported?.seats.white.rating).toBe(2300);

    const restored = gameStore(dir).getPublic(gameId);
    expect(restored.seats.white.rating).toBe(2300);
    expect(restored.seats.black.rating).toBe(2450);
    expect(restored.pgn).toContain('[WhiteElo "2300"]');

    const snapshot = store.get(gameId).toSnapshot();
    const bad = {
      ...snapshot,
      seats: { ...snapshot.seats, white: { ...snapshot.seats.white, rating: 0 } }
    };
    expect(parseSnapshot(bad)).toBeNull();
  });

  it('persists an imported clock and per-move snapshots', () => {
    const dir = tempDir();
    const store = gameStore(dir);
    const imported = store.importGame({
      white: 'Alice',
      black: 'Bob',
      moves: ['e4', 'e5'],
      result: '1-0',
      clock: { category: 'blitz', label: '3 + 2', baseMs: 180_000, incrementMs: 2_000 },
      moveClocks: [
        { whiteMs: 178_000, blackMs: 180_000 },
        { whiteMs: 178_000, blackMs: 176_000 }
      ]
    });
    const gameId = imported?.id ?? '';

    const restored = gameStore(dir).getPublic(gameId);
    expect(restored.clock).toMatchObject({
      category: 'blitz',
      whiteMs: 178_000,
      blackMs: 176_000,
      turnStartedAt: null
    });
    expect(restored.moves.map((move) => move.clocks)).toEqual([
      { whiteMs: 178_000, blackMs: 180_000 },
      { whiteMs: 178_000, blackMs: 176_000 }
    ]);
  });

  it('persists draw offers and finished games', () => {
    const dir = tempDir();
    const store = gameStore(dir);

    const drawn = store.create({ as: 'white', name: 'Alice', kind: 'human' });
    const black = store.join(drawn.game.id, 'black', 'Bob', 'human');
    store.draw(drawn.game.id, 'offer', drawn.token ?? '');

    const resigned = store.create({ as: 'black', name: 'Carol', kind: 'llm' });
    store.join(resigned.game.id, 'white', 'Dave', 'human');
    store.resign(resigned.game.id, resigned.token ?? '');

    const reloaded = gameStore(dir);
    expect(reloaded.getPublic(drawn.game.id).drawOffer).toBe('white');
    reloaded.draw(drawn.game.id, 'accept', black.token);
    expect(reloaded.getPublic(drawn.game.id).status).toEqual({
      phase: 'draw',
      winner: null,
      reason: 'agreement'
    });

    expect(reloaded.getPublic(resigned.game.id).status).toEqual({
      phase: 'resigned',
      winner: 'white',
      reason: 'black resigned'
    });
  });

  it('persists clocks and resumes them without charging downtime', () => {
    const dir = tempDir();
    const store = gameStore(dir, false);
    const created = store.create({
      as: 'white',
      name: 'Alice',
      kind: 'human',
      timeControl: { category: 'rapid', label: '10 + 5', baseMs: 600_000, incrementMs: 5_000 }
    });
    const gameId = created.game.id;
    store.join(gameId, 'black', 'Bob', 'human');
    store.move(gameId, 'e4', created.token ?? '');

    const saved = storage(dir).load()[0];
    expect(saved?.clock?.label).toBe('10 + 5');
    expect(saved?.clock?.whiteMs).toBeGreaterThanOrEqual(600_000);
    expect(saved?.moves[0]?.clocks?.whiteMs).toBeGreaterThan(0);

    const reloaded = gameStore(dir, false);
    const restored = reloaded.getPublic(gameId);
    expect(restored.clock?.label).toBe('10 + 5');
    expect(restored.clock?.blackMs).toBe(600_000);
    expect(restored.clock?.turnStartedAt).not.toBeNull();

    // Older snapshots without a clock still validate as untimed.
    const legacy: Record<string, unknown> = { ...store.get(gameId).toSnapshot() };
    delete legacy.clock;
    expect(parseSnapshot(legacy)?.clock).toBeNull();
  });

  it('does not start a clock for a saved game with an open seat', () => {
    const dir = tempDir();
    const store = gameStore(dir, false);
    const created = store.create({
      as: 'black',
      name: 'Taylor',
      kind: 'human',
      timeControl: { category: 'rapid', label: '10 min', baseMs: 600_000, incrementMs: 0 }
    });
    expect(created.game.clock?.turnStartedAt).toBeNull();

    const reloaded = gameStore(dir, false);
    const restored = reloaded.getPublic(created.game.id);

    expect(restored.seats.white.kind).toBe('open');
    expect(restored.clock?.turnStartedAt).toBeNull();
    expect(restored.clock?.whiteMs).toBe(600_000);
    expect(restored.status.phase).toBe('playing');

    reloaded.tick(Date.now() + 3_600_000);
    expect(reloaded.getPublic(created.game.id).status.phase).toBe('playing');
  });

  it('skips corrupt rows instead of failing to start', () => {
    const dir = tempDir();
    const store = gameStore(dir);
    const created = store.create({ as: 'none', name: 'Hotseat', kind: 'human' });
    const storeDb = storage(dir);
    const db = sqlite(dir);

    db.prepare<[string, string, number, number]>(
      'INSERT INTO games (id, snapshot, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).run('broken', '{ not json', 1, 1);
    db.prepare<[string, string, number, number]>(
      'INSERT INTO games (id, snapshot, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).run('wrongshape', JSON.stringify({ version: 99 }), 1, 1);

    // The skip is the behaviour under test, so its warning is asserted rather
    // than allowed to print while the suite runs.
    const warnings = captureWarnings();
    const loaded = storeDb.load();
    warnings.restore();

    expect(loaded.map((snapshot) => snapshot.id)).toEqual([created.game.id]);
    expect(warnings.messages).toContain('Ignoring saved game with an invalid format: wrongshape');
    expect(
      warnings.messages.some((message) =>
        message.startsWith('Ignoring unreadable saved game broken')
      )
    ).toBe(true);
    expect(warnings.causes.some((cause) => cause instanceof SyntaxError)).toBe(true);
    expect(parseSnapshot({ version: 99 })).toBeNull();
    expect(parseSnapshot(null)).toBeNull();
  });

  it('saves, reloads, validates, and removes reviews', () => {
    const dir = tempDir();
    const store = gameStore(dir);
    const game = store.create({ as: 'none', name: 'Hotseat', kind: 'human' }).game;
    const storeDb = storage(dir);
    const db = sqlite(dir);
    const review = {
      version: 1 as const,
      gameId: game.id,
      moveCount: 0,
      engineName: 'Stockfish 19',
      depth: 14,
      createdAt: 1,
      durationMs: 10,
      accuracy: { white: 100, black: 100 },
      counts: {
        white: {
          book: 0,
          ingenious: 0,
          brilliant: 0,
          great: 0,
          best: 0,
          excellent: 0,
          tricky: 0,
          good: 0,
          inaccuracy: 0,
          mistake: 0,
          miss: 0,
          blunder: 0,
          forced: 0
        },
        black: {
          book: 0,
          ingenious: 0,
          brilliant: 0,
          great: 0,
          best: 0,
          excellent: 0,
          tricky: 0,
          good: 0,
          inaccuracy: 0,
          mistake: 0,
          miss: 0,
          blunder: 0,
          forced: 0
        }
      },
      evalGraph: [0],
      moves: []
    };

    storeDb.saveReview(review);
    expect(storeDb.loadReview(review.gameId)?.engineName).toBe('Stockfish 19');
    expect(storeDb.loadReview(review.gameId)?.classifier).toBeUndefined();

    // The heuristics version rides along so stale caches can be re-analysed.
    storeDb.saveReview({ ...review, classifier: 2 });
    expect(storeDb.loadReview(review.gameId)?.classifier).toBe(2);

    // A review saved before a label existed simply has no key for it and reads
    // back as zero, so adding "ingenious" never invalidates older reviews.
    const legacyCounts = {
      book: 0,
      brilliant: 1,
      great: 0,
      best: 3,
      excellent: 0,
      good: 0,
      inaccuracy: 0,
      mistake: 0,
      miss: 0,
      blunder: 0,
      forced: 0
    };
    db.prepare<[string, string]>('UPDATE reviews SET summary = ? WHERE game_id = ?').run(
      JSON.stringify({ ...review, counts: { white: legacyCounts, black: legacyCounts } }),
      review.gameId
    );
    expect(storeDb.loadReview(review.gameId)?.counts.white.ingenious).toBe(0);
    expect(storeDb.loadReview(review.gameId)?.counts.white.brilliant).toBe(1);

    // A summary that no longer parses is skipped, with a warning naming the game.
    const warnings = captureWarnings();
    db.prepare<[string, string]>('UPDATE reviews SET summary = ? WHERE game_id = ?').run(
      '{"version":1}',
      review.gameId
    );
    expect(storeDb.loadReview(review.gameId)).toBeNull();
    warnings.restore();
    expect(warnings.messages).toContain(
      `Ignoring saved review with an invalid format: ${review.gameId}`
    );

    storeDb.saveReview(review);
    storeDb.removeReview(review.gameId);
    expect(storeDb.loadReview(review.gameId)).toBeNull();

    // Deleting the game removes its review through the foreign key.
    storeDb.saveReview(review);
    store.delete(game.id);
    expect(storeDb.loadReview(review.gameId)).toBeNull();
  });
});
