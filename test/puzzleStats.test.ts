import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { openDatabase } from '../src/database.js';
import { PuzzleService } from '../src/puzzles/service.js';
import { PuzzleStatsStore, type PuzzleStatsStoreLike } from '../src/puzzles/stats.js';
import { PuzzleStorage } from '../src/puzzles/storage.js';
import { ProfileStore } from '../src/profiles/store.js';
import {
  applyPuzzleOutcome,
  EMPTY_PUZZLE_STATS,
  type PuzzleAttemptResult,
  type PuzzleStats,
  type PuzzleStatsResponse
} from '../src/shared/puzzles.js';
import { sessionCookie, startServer } from './appServer.js';
import { samplePuzzle } from './puzzleFixtures.js';

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-stats-'));
}

/** A stats store call that always fails, for the swallowed-failure test. */
function fail(): never {
  throw new Error('stats on fire');
}

describe('puzzle counter fold', { tags: ['unit'] }, () => {
  it('counts the first move of an attempt and breaks the streak on a miss', () => {
    const fresh = applyPuzzleOutcome(EMPTY_PUZZLE_STATS, {
      step: 0,
      correct: false,
      solved: false
    });
    expect(fresh).toEqual({ solved: 0, attempted: 1, streak: 0, bestStreak: 0 });

    const missedLater = applyPuzzleOutcome(
      { solved: 2, attempted: 5, streak: 2, bestStreak: 2 },
      { step: 1, correct: false, solved: false }
    );
    expect(missedLater).toEqual({ solved: 2, attempted: 5, streak: 0, bestStreak: 2 });
  });

  it('leaves the streak and solved count alone on a correct non-final move', () => {
    const next = applyPuzzleOutcome(
      { solved: 1, attempted: 3, streak: 1, bestStreak: 1 },
      { step: 1, correct: true, solved: false }
    );
    expect(next).toEqual({ solved: 1, attempted: 3, streak: 1, bestStreak: 1 });
  });

  it('grows solved and the streak on a clean solve and remembers the best', () => {
    const first = applyPuzzleOutcome(EMPTY_PUZZLE_STATS, {
      step: 0,
      correct: true,
      solved: true
    });
    expect(first).toEqual({ solved: 1, attempted: 1, streak: 1, bestStreak: 1 });

    const second = applyPuzzleOutcome(first, { step: 0, correct: true, solved: true });
    expect(second).toEqual({ solved: 2, attempted: 2, streak: 2, bestStreak: 2 });

    const missed = applyPuzzleOutcome(second, { step: 0, correct: false, solved: false });
    const rebuilt = applyPuzzleOutcome(missed, { step: 0, correct: true, solved: true });
    expect(rebuilt).toEqual({ solved: 3, attempted: 4, streak: 1, bestStreak: 2 });
  });
});

describe('PuzzleStatsStore', { tags: ['integration'] }, () => {
  it('has no row for a fresh account and records moves into one', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    const store = new PuzzleStatsStore(dir);
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      expect(store.stats(aliceId)).toBeNull();

      const attempt = store.record(aliceId, { step: 0, correct: false, solved: false });
      expect(attempt).toEqual({ solved: 0, attempted: 1, streak: 0, bestStreak: 0 });
      expect(store.stats(aliceId)).toEqual(attempt);

      // Another account keeps its own counters.
      const bob = profiles.signup({ username: 'bob', password: 'correct horse' });
      expect(store.stats(bob.profile.id)).toBeNull();
    } finally {
      store.close();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists across reopen, adopts only empty accounts, and survives a reset', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    let store: PuzzleStatsStore | null = new PuzzleStatsStore(dir);
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      store.record(aliceId, { step: 0, correct: true, solved: true });
      store.close();

      store = new PuzzleStatsStore(dir);
      expect(store.stats(aliceId)).toEqual({ solved: 1, attempted: 1, streak: 1, bestStreak: 1 });

      // Stored counters win over the browser's local ones.
      expect(store.adopt(aliceId, { solved: 9, attempted: 9, streak: 9, bestStreak: 9 })).toEqual({
        solved: 1,
        attempted: 1,
        streak: 1,
        bestStreak: 1
      });

      // A fresh account adopts the browser's counters, clamped to the invariants.
      const bob = profiles.signup({ username: 'bob', password: 'correct horse' });
      expect(
        store.adopt(bob.profile.id, { solved: 3, attempted: 2, streak: 4, bestStreak: 1 })
      ).toEqual({ solved: 3, attempted: 3, streak: 4, bestStreak: 4 });

      // Resetting keeps a zero row, so stale local counters are never re-adopted.
      expect(store.reset(aliceId)).toEqual(EMPTY_PUZZLE_STATS);
      expect(store.adopt(aliceId, { solved: 5, attempted: 5, streak: 5, bestStreak: 5 })).toEqual(
        EMPTY_PUZZLE_STATS
      );
      store.close();

      // Deleting the account removes its counters with it.
      const db = openDatabase(dir);
      try {
        db.prepare<[string]>('DELETE FROM accounts WHERE id = ?').run(aliceId);
        const rows = db
          .prepare<[], { total: number }>('SELECT COUNT(*) AS total FROM puzzle_stats')
          .get();
        expect(rows?.total).toBe(1);
      } finally {
        db.close();
      }
    } finally {
      store.close();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PuzzleService stats', { tags: ['integration'] }, () => {
  it('counts signed-in attempts and leaves anonymous play to the browser', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;

      expect(service.stats(aliceId)).toBeNull();
      const anonymous = service.attempt('00sHx', 'a2e6', 0);
      expect(anonymous.stats).toBeNull();
      expect(service.stats(aliceId)).toBeNull();

      // A refused out-of-order move records nothing.
      expect(() => service.attempt('00sHx', 'f7f8', 1, aliceId)).toThrow(/in order/u);
      expect(service.stats(aliceId)).toBeNull();

      // A wrong first move counts one attempt.
      const miss = service.attempt('00sHx', 'h2h4', 0, aliceId);
      expect(miss.stats).toEqual({ solved: 0, attempted: 1, streak: 0, bestStreak: 0 });

      // The clean solve afterwards grows the streak and is what GET reports.
      const first = service.attempt('00sHx', 'a2e6', 0, aliceId);
      expect(first.stats).toEqual({ solved: 0, attempted: 2, streak: 0, bestStreak: 0 });
      const second = service.attempt('00sHx', 'f7f8', 1, aliceId);
      expect(second.stats).toEqual({ solved: 1, attempted: 2, streak: 1, bestStreak: 1 });
      expect(service.stats(aliceId)).toEqual(second.stats);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('disables counters when the store is null and swallows a store failure', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const logs: string[] = [];
    const broken: PuzzleStatsStoreLike = {
      stats: () => null,
      record: fail,
      adopt: fail,
      reset: fail,
      close: () => {}
    };
    const off = new PuzzleService({ dataDir: dir, storage, enabled: true, stats: null });
    const failing = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      stats: broken,
      log: (message) => {
        logs.push(message);
      }
    });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;

      expect(off.attempt('00sHx', 'a2e6', 0, aliceId).correct).toBe(true);
      expect(off.attempt('00sHx', 'a2e6', 0, aliceId).stats).toBeNull();
      expect(off.stats(aliceId)).toBeNull();

      const kept = failing.attempt('00sHx', 'a2e6', 0, aliceId);
      expect(kept.correct).toBe(true);
      expect(kept.stats).toBeNull();
      expect(logs.some((line) => line.includes('stats on fire'))).toBe(true);
    } finally {
      off.dispose();
      failing.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** A real puzzle service serving the sample puzzle behind the HTTP routes. */
async function withPuzzleServer(work: (base: string) => Promise<void>): Promise<void> {
  const dir = tempDir();
  const storage = new PuzzleStorage(dir);
  const profiles = new ProfileStore({ dataDir: dir });
  storage.insertMany([samplePuzzle()]);
  const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
  const server = await startServer({ puzzles: service, profiles });
  try {
    await work(server.base);
  } finally {
    await server.close();
    service.dispose();
    profiles.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function signup(base: string, username: string): Promise<string> {
  const response = await fetch(`${base}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'correct horse' })
  });
  if (response.status !== 201) throw new Error(`Signup failed (${response.status})`);
  return sessionCookie(response);
}

async function statsResponse(response: Response): Promise<PuzzleStats | null> {
  return ((await response.json()) as PuzzleStatsResponse).stats;
}

describe('puzzle stats API', { tags: ['integration'] }, () => {
  it('returns null while signed out and refuses anonymous writes', async () => {
    await withPuzzleServer(async (base) => {
      const anonymous = await fetch(`${base}/api/puzzles/stats`);
      expect(anonymous.status).toBe(200);
      expect(await statsResponse(anonymous)).toBeNull();

      const adopt = await fetch(`${base}/api/puzzles/stats`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(EMPTY_PUZZLE_STATS)
      });
      expect(adopt.status).toBe(401);

      const reset = await fetch(`${base}/api/puzzles/stats/reset`, { method: 'POST' });
      expect(reset.status).toBe(401);
    });
  });

  it('seeds a fresh account, keeps stored counters, and resets to zeros', async () => {
    await withPuzzleServer(async (base) => {
      const cookie = await signup(base, 'alice');
      const headers = { 'Content-Type': 'application/json', Cookie: cookie };

      const empty = await fetch(`${base}/api/puzzles/stats`, { headers: { Cookie: cookie } });
      expect(await statsResponse(empty)).toBeNull();

      const seeded = await fetch(`${base}/api/puzzles/stats`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ solved: 4, attempted: 6, streak: 2, bestStreak: 3 })
      });
      expect(seeded.status).toBe(200);
      expect(await statsResponse(seeded)).toEqual({
        solved: 4,
        attempted: 6,
        streak: 2,
        bestStreak: 3
      });

      // A second browser's counter values never overwrite stored ones.
      const stale = await fetch(`${base}/api/puzzles/stats`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(EMPTY_PUZZLE_STATS)
      });
      expect(await statsResponse(stale)).toEqual({
        solved: 4,
        attempted: 6,
        streak: 2,
        bestStreak: 3
      });

      // Another account sees none of Alice's counters.
      const bobCookie = await signup(base, 'bob');
      const bobs = await fetch(`${base}/api/puzzles/stats`, {
        headers: { Cookie: bobCookie }
      });
      expect(await statsResponse(bobs)).toBeNull();

      const reset = await fetch(`${base}/api/puzzles/stats/reset`, {
        method: 'POST',
        headers: { Cookie: cookie }
      });
      expect(reset.status).toBe(200);
      expect(await statsResponse(reset)).toEqual(EMPTY_PUZZLE_STATS);
      const after = await fetch(`${base}/api/puzzles/stats`, { headers: { Cookie: cookie } });
      expect(await statsResponse(after)).toEqual(EMPTY_PUZZLE_STATS);
    });
  });

  it('reports 503 writes when puzzle training is not enabled', async () => {
    const server = await startServer({});
    try {
      const cookie = await signup(server.base, 'carol');
      const adopt = await fetch(`${server.base}/api/puzzles/stats`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify(EMPTY_PUZZLE_STATS)
      });
      expect(adopt.status).toBe(503);
      const reset = await fetch(`${server.base}/api/puzzles/stats/reset`, {
        method: 'POST',
        headers: { Cookie: cookie }
      });
      expect(reset.status).toBe(503);
    } finally {
      await server.close();
    }
  });

  it('persists signed-in solve counters across HTTP requests', async () => {
    await withPuzzleServer(async (base) => {
      const cookie = await signup(base, 'alice');
      const attempt = (move: string, step: number): Promise<Response> =>
        fetch(`${base}/api/puzzles/00sHx/attempt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({ move, step })
        });

      const first = (await (await attempt('a2e6', 0)).json()) as PuzzleAttemptResult;
      expect(first.stats).toEqual({ solved: 0, attempted: 1, streak: 0, bestStreak: 0 });
      const solved = (await (await attempt('f7f8', 1)).json()) as PuzzleAttemptResult;
      expect(solved.stats).toEqual({ solved: 1, attempted: 1, streak: 1, bestStreak: 1 });

      // A fresh page load reads the same counters back from the server.
      const stored = await fetch(`${base}/api/puzzles/stats`, { headers: { Cookie: cookie } });
      expect(await statsResponse(stored)).toEqual({
        solved: 1,
        attempted: 1,
        streak: 1,
        bestStreak: 1
      });
    });
  });
});
