import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { openDatabase } from '../src/database.js';
import { PuzzleHistoryStore, type PuzzleHistoryStoreLike } from '../src/puzzles/history.js';
import { PuzzleService } from '../src/puzzles/service.js';
import { PuzzleStorage } from '../src/puzzles/storage.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { PuzzleHistoryEntry, PuzzleHistoryInput } from '../src/shared/puzzles.js';
import { sessionCookie, startServer } from './appServer.js';
import { samplePuzzle } from './puzzleFixtures.js';

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-history-'));
}

async function historyOf(response: Response): Promise<{ history: readonly PuzzleHistoryEntry[] }> {
  return (await response.json()) as { history: readonly PuzzleHistoryEntry[] };
}

const ENTRY: PuzzleHistoryInput = {
  puzzleId: '00sHx',
  puzzleRating: 1760,
  themes: ['mate', 'mateIn2'],
  solved: false,
  score: 0.5,
  steps: 1,
  hints: 1,
  ratingDelta: null
};

describe('PuzzleHistoryStore', { tags: ['integration'] }, () => {
  it('records, orders newest first, limits, and clears in memory', () => {
    const store = new PuzzleHistoryStore({ now: () => 1_000 });
    try {
      const first = store.record('alice', ENTRY);
      expect(first).toEqual({ id: 1, ...ENTRY, createdAt: 1_000 });
      // Clamp out-of-range caller input.
      const second = store.record('alice', {
        ...ENTRY,
        puzzleId: 'p2',
        puzzleRating: 1499.6,
        themes: ['fork', ''],
        solved: true,
        score: 2.5,
        steps: -3,
        hints: 1.9,
        ratingDelta: 12.4
      });
      expect(second).toMatchObject({
        id: 2,
        puzzleId: 'p2',
        puzzleRating: 1500,
        themes: ['fork'],
        solved: true,
        score: 1,
        steps: 0,
        hints: 1,
        ratingDelta: 12
      });

      expect(store.list('alice').map((entry) => entry.id)).toEqual([2, 1]);
      expect(store.list('alice', 1).map((entry) => entry.id)).toEqual([2]);
      expect(store.list('bob')).toEqual([]);

      store.clear('alice');
      expect(store.list('alice')).toEqual([]);
      store.clear('alice');
    } finally {
      store.close();
    }
  });

  it('persists across reopen, survives puzzle wipes, and cascades with the account', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    let store: PuzzleHistoryStore | null = new PuzzleHistoryStore({
      dataDir: dir,
      now: () => 5_000
    });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      const bob = profiles.signup({ username: 'bob', password: 'correct horse' });

      const saved = store.record(aliceId, ENTRY);
      expect(saved.id).toBeGreaterThan(0);
      store.record(aliceId, {
        ...ENTRY,
        puzzleId: 'p2',
        solved: true,
        score: 1,
        steps: 2,
        hints: 0,
        ratingDelta: 15
      });
      store.record(bob.profile.id, { ...ENTRY, puzzleId: 'bob-p', puzzleRating: null });
      store.close();

      store = new PuzzleHistoryStore({ dataDir: dir });
      const rows = store.list(aliceId);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        puzzleId: 'p2',
        puzzleRating: 1760,
        themes: ['mate', 'mateIn2'],
        solved: true,
        score: 1,
        steps: 2,
        hints: 0,
        ratingDelta: 15
      });
      expect(rows[1]).toMatchObject({
        puzzleId: '00sHx',
        solved: false,
        score: 0.5,
        steps: 1,
        hints: 1,
        ratingDelta: null
      });
      expect(store.list(aliceId, 1)).toHaveLength(1);
      expect(store.list(bob.profile.id)[0]?.puzzleRating).toBeNull();

      const db = openDatabase(dir);
      try {
        // History has no FK to puzzles, so clearing the index keeps every row.
        db.prepare('DELETE FROM puzzles').run();
        expect(store.list(aliceId)).toHaveLength(2);

        db.prepare<[string]>('DELETE FROM accounts WHERE id = ?').run(aliceId);
        expect(store.list(aliceId)).toEqual([]);
        expect(store.list(bob.profile.id)).toHaveLength(1);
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

describe('PuzzleService history', { tags: ['integration'] }, () => {
  it('records settled misses and solves, with hints and rating deltas', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle(), { ...samplePuzzle(), id: 'eq1000', rating: 1000 }]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;

      // An intermediate correct move is not a settled attempt.
      expect(service.attempt('00sHx', 'a2e6', 0, aliceId).correct).toBe(true);
      expect(service.history(aliceId)).toEqual([]);

      const solved = service.attempt('00sHx', 'f7f8', 1, aliceId);
      expect(solved.solved).toBe(true);
      const solvedRows = service.history(aliceId) ?? [];
      expect(solvedRows).toHaveLength(1);
      expect(solvedRows[0]).toMatchObject({
        puzzleId: '00sHx',
        puzzleRating: 1760,
        themes: ['mate', 'mateIn2', 'middlegame', 'short'],
        solved: true,
        score: 1,
        steps: 2,
        hints: 0,
        ratingDelta: solved.rating?.delta ?? null
      });
      expect(solvedRows[0]?.ratingDelta).toBeGreaterThan(0);
      expect(solvedRows[0]?.createdAt).toBeGreaterThan(0);

      // A wrong move records a miss with the rating delta it settled.
      const bob = profiles.signup({ username: 'bob', password: 'correct horse' });
      const bobId = bob.profile.id;
      const miss = service.attempt('00sHx', 'h2h4', 0, bobId);
      const missRows = service.history(bobId) ?? [];
      expect(missRows).toHaveLength(1);
      expect(missRows[0]).toMatchObject({
        solved: false,
        score: 0,
        steps: 0,
        hints: 0,
        ratingDelta: miss.rating?.delta ?? null
      });
      expect(missRows[0]?.ratingDelta).toBeLessThan(0);

      // Solving after a settled miss is recorded, with no delta (already rated).
      expect(service.attempt('00sHx', 'a2e6', 0, bobId).rating).toBeNull();
      const replay = service.attempt('00sHx', 'f7f8', 1, bobId);
      expect(replay.rating).toBeNull();
      const replayRows = service.history(bobId) ?? [];
      expect(replayRows).toHaveLength(2);
      expect(replayRows[0]).toMatchObject({
        solved: true,
        score: 1,
        steps: 2,
        hints: 0,
        ratingDelta: null
      });

      // Hints are counted and halve the recorded score.
      const carol = profiles.signup({ username: 'carol', password: 'correct horse' });
      const carolId = carol.profile.id;
      service.hint('eq1000', 0, carolId);
      service.hint('eq1000', 0, carolId);
      expect(service.attempt('eq1000', 'a2e6', 0, carolId).hinted).toBe(true);
      const hinted = service.attempt('eq1000', 'f7f8', 1, carolId);
      const carolRows = service.history(carolId) ?? [];
      expect(carolRows[0]).toMatchObject({
        solved: true,
        score: 0.5,
        steps: 2,
        hints: 2,
        ratingDelta: hinted.rating?.delta ?? null
      });

      // A hinted miss keeps its partial fraction, halved, and the hint count.
      const dave = profiles.signup({ username: 'dave', password: 'correct horse' });
      const daveId = dave.profile.id;
      service.hint('eq1000', 0, daveId);
      service.attempt('eq1000', 'a2e6', 0, daveId);
      const hintedMiss = service.attempt('eq1000', 'h2h4', 1, daveId);
      const daveRow = (service.history(daveId) ?? [])[0];
      expect(daveRow).toMatchObject({
        solved: false,
        score: 0.25,
        steps: 1,
        hints: 1,
        ratingDelta: hintedMiss.rating?.delta ?? null
      });

      // Repeating the same wrong move at the same step is one settled miss.
      const repeat = profiles.signup({ username: 'frank', password: 'correct horse' });
      const repeatId = repeat.profile.id;
      service.attempt('eq1000', 'h2h4', 0, repeatId);
      service.attempt('eq1000', 'h2h4', 0, repeatId);
      expect(service.history(repeatId)).toHaveLength(1);

      // Anonymous attempts are never recorded server-side; limit and clear work.
      expect(service.attempt('00sHx', 'a2e6', 0, null, '10.0.0.1').correct).toBe(true);
      expect(service.history(aliceId, 1)).toHaveLength(1);
      service.clearHistory(aliceId);
      expect(service.history(aliceId)).toEqual([]);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('treats history as optional and swallows write failures', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const logs: string[] = [];
    const failing: PuzzleHistoryStoreLike = {
      record: () => {
        throw new Error('history on fire');
      },
      list: () => [],
      clear: () => {},
      close: () => {}
    };
    const off = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      history: null,
      log: () => {}
    });
    const broken = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      history: failing,
      log: (line) => {
        logs.push(line);
      }
    });
    try {
      const alice = profiles.signup({ username: 'erin', password: 'correct horse' });
      const aliceId = alice.profile.id;
      expect(off.history(aliceId)).toBeNull();
      expect(off.attempt('00sHx', 'a2e6', 0, aliceId).correct).toBe(true);
      off.clearHistory(aliceId);

      const missed = broken.attempt('00sHx', 'h2h4', 0, aliceId);
      expect(missed.correct).toBe(false);
      expect(missed.rating).not.toBeNull();
      expect(logs.some((line) => line.includes('history on fire'))).toBe(true);
    } finally {
      off.dispose();
      broken.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves and clears history over HTTP for the signed-in account', async () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    const server = await startServer({ puzzles: service, profiles });
    try {
      const anonymous = await fetch(`${server.base}/api/puzzles/history`);
      expect(anonymous.status).toBe(200);
      expect(await historyOf(anonymous)).toEqual({ history: [] });
      const anonymousDelete = await fetch(`${server.base}/api/puzzles/history`, {
        method: 'DELETE'
      });
      expect(anonymousDelete.status).toBe(401);

      const signup = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse' })
      });
      const cookie = sessionCookie(signup);
      const headers = { 'Content-Type': 'application/json', Cookie: cookie };

      const wrong = await fetch(`${server.base}/api/puzzles/00sHx/attempt`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ move: 'h2h4', step: 0 })
      });
      expect(wrong.status).toBe(200);

      const listed = await fetch(`${server.base}/api/puzzles/history?limit=5`, {
        headers: { Cookie: cookie }
      });
      expect(listed.status).toBe(200);
      const { history } = await historyOf(listed);
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        puzzleId: '00sHx',
        puzzleRating: 1760,
        solved: false,
        score: 0,
        steps: 0,
        hints: 0
      });
      expect(history[0]?.ratingDelta).toBeLessThan(0);

      const cleared = await fetch(`${server.base}/api/puzzles/history`, {
        method: 'DELETE',
        headers: { Cookie: cookie }
      });
      expect(cleared.status).toBe(200);
      expect(await historyOf(cleared)).toEqual({ history: [] });
      const after = await fetch(`${server.base}/api/puzzles/history`, {
        headers: { Cookie: cookie }
      });
      expect(await historyOf(after)).toEqual({ history: [] });
    } finally {
      await server.close();
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
