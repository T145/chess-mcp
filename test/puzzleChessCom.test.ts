import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { PuzzleService } from '../src/puzzles/service.js';
import { PuzzleStorage } from '../src/puzzles/storage.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { FetchLike } from '../src/shared/fetch.js';
import { CHESSCOM_DAILY, CHESSCOM_RANDOM } from './puzzleFixtures.js';

const DAILY_ID = 'chesscom-daily-2027-01-01';
const DAILY_NOW = Date.UTC(2027, 0, 1, 12);

const OFFLINE_FETCH: FetchLike = () => Promise.reject(new Error('network should not be called'));

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-chesscom-'));
}

function jsonFetch(payload: unknown): FetchLike {
  return () =>
    Promise.resolve(
      new Response(JSON.stringify(payload), {
        headers: { 'content-type': 'application/json' }
      })
    );
}

describe('Chess.com puzzles', { tags: ['integration'] }, () => {
  it('stores the daily puzzle and serves the stored copy for the rest of the day', async () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const calls: string[] = [];
    const answer = jsonFetch(CHESSCOM_DAILY);
    const fetchImpl: FetchLike = (url) => {
      calls.push(url);
      return answer(url);
    };
    const service = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      log: () => {},
      fetchImpl,
      now: () => DAILY_NOW
    });
    try {
      const first = await service.daily();
      expect(first.puzzle.id).toBe(DAILY_ID);
      expect(first.puzzle.rating).toBeNull();
      expect(first.puzzle.source).toBe('chesscom');
      expect(first.puzzle.lastMove).toBeNull();
      expect(first.puzzle.moveCount).toBe(2);
      expect(first.puzzle.title).toBe('The New You');
      expect(first.puzzle.publishedAt).toBe(1_798_790_400_000);
      expect(first.puzzle.sourceUrl).toBe('https://www.chess.com/daily/2027-01-01');
      expect(first.puzzle.popularity).toBe(0);
      expect(first.puzzle.plays).toBe(0);
      expect(first.meta.title).toBe('The New You');
      expect(first.meta.url).toBe('https://www.chess.com/daily/2027-01-01');
      expect(first.meta.publishTime).toBe(1_798_790_400_000);
      expect(calls).toEqual(['https://api.chess.com/pub/puzzle']);
      const stored = storage.get(DAILY_ID);
      expect(stored?.moves).toBe('e8h8 g7h8 f7f8n');
      expect(stored?.title).toBe('The New You');
      expect(stored?.publishedAt).toBe(1_798_790_400_000);
      expect(stored?.sourceUrl).toBe('https://www.chess.com/daily/2027-01-01');
      expect(stored?.imageUrl).toContain('dynboard');
      expect(stored?.popularity).toBe(0);
      expect(stored?.plays).toBe(0);

      // The stored copy answers the rest of the day without another request.
      const second = await service.daily();
      expect(second).toEqual(first);
      expect(calls).toHaveLength(1);

      // refresh forces a fetch, and the upsert keeps one row.
      expect(await service.daily({ refresh: true })).toEqual(first);
      expect(calls).toHaveLength(2);
      expect(storage.count()).toBe(1);
    } finally {
      service.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not treat a Chess.com puzzle as a ready Lichess index', async () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const service = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      log: () => {},
      fetchImpl: jsonFetch(CHESSCOM_DAILY),
      now: () => DAILY_NOW
    });
    try {
      await service.daily();
      expect(storage.count('chesscom')).toBe(1);
      expect(service.statusInfo().phase).toBe('idle');
      expect(service.next()).toBeNull();
    } finally {
      service.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the daily puzzle metadata across a restart', async () => {
    const dir = tempDir();
    const first = new PuzzleService({
      dataDir: dir,
      storage: new PuzzleStorage(dir),
      enabled: true,
      log: () => {},
      fetchImpl: jsonFetch(CHESSCOM_DAILY),
      now: () => DAILY_NOW
    });
    let expected: Awaited<ReturnType<PuzzleService['daily']>>;
    try {
      expected = await first.daily();
    } finally {
      first.dispose();
    }

    const second = new PuzzleService({
      dataDir: dir,
      storage: new PuzzleStorage(dir),
      enabled: true,
      log: () => {},
      fetchImpl: OFFLINE_FETCH,
      now: () => DAILY_NOW
    });
    try {
      expect(await second.daily()).toEqual(expected);
    } finally {
      second.dispose();
    }

    // A different day is not today's stored copy, so it goes to the network.
    const tomorrow = new PuzzleService({
      dataDir: dir,
      storage: new PuzzleStorage(dir),
      enabled: true,
      log: () => {},
      fetchImpl: OFFLINE_FETCH,
      now: () => Date.UTC(2027, 0, 2, 12)
    });
    try {
      await expect(tomorrow.daily()).rejects.toThrow(/network should not be called/u);
    } finally {
      tomorrow.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fetches a random puzzle every time and upserts the same id', async () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const calls: string[] = [];
    const answer = jsonFetch(CHESSCOM_RANDOM);
    const fetchImpl: FetchLike = (url) => {
      calls.push(url);
      return answer(url);
    };
    const service = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      log: () => {},
      fetchImpl,
      now: () => DAILY_NOW
    });
    try {
      const first = await service.random();
      const second = await service.random();
      expect(calls).toEqual([
        'https://api.chess.com/pub/puzzle/random',
        'https://api.chess.com/pub/puzzle/random'
      ]);
      expect(first.puzzle.id).toMatch(/^chesscom-random-2013-07-08-[0-9a-f]{8}$/u);
      expect(second.puzzle.id).toBe(first.puzzle.id);
      expect(first.puzzle.rating).toBeNull();
      expect(first.meta.title).toBe('The Right Pieces At The Right Time');
      expect(storage.count()).toBe(1);
    } finally {
      service.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('checks moves on a Chess.com puzzle without moving the account rating', async () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    const service = new PuzzleService({
      dataDir: dir,
      storage: new PuzzleStorage(dir),
      enabled: true,
      log: () => {},
      fetchImpl: jsonFetch(CHESSCOM_DAILY),
      now: () => DAILY_NOW
    });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      await service.daily();

      const step = service.attempt(DAILY_ID, 'e8h8', 0, aliceId);
      expect(step.correct).toBe(true);
      expect(step.rating).toBeNull();
      expect(step.stats?.attempted).toBe(1);

      const solved = service.attempt(DAILY_ID, 'f7f8n', 1, aliceId);
      expect(solved.solved).toBe(true);
      expect(solved.rating).toBeNull();
      expect(solved.stats?.solved).toBe(1);
      expect(service.rating(aliceId)).toEqual({ rating: 1200, games: 0 });
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports network, HTTP, and payload failures as user errors', async () => {
    const dir = tempDir();
    const build = (fetchImpl: FetchLike): PuzzleService =>
      new PuzzleService({
        dataDir: dir,
        storage: new PuzzleStorage(dir),
        enabled: true,
        log: () => {},
        fetchImpl
      });
    try {
      const down = build(() => Promise.reject(new Error('socket hang up')));
      await expect(down.daily()).rejects.toThrow(/Could not reach Chess.com.*socket hang up/u);
      down.dispose();

      const http500 = build(() => Promise.resolve(new Response('oops', { status: 500 })));
      await expect(http500.daily()).rejects.toThrow(/HTTP 500/u);
      http500.dispose();

      const notJson = build(() =>
        Promise.resolve(new Response('<html>nope</html>', { status: 200 }))
      );
      await expect(notJson.random()).rejects.toThrow(/unreadable random puzzle/u);
      notJson.dispose();

      const badPayload = build(jsonFetch({ title: 'No position' }));
      await expect(badPayload.daily()).rejects.toThrow(/could not be read/u);
      badPayload.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
