import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { PuzzleService } from '../src/puzzles/service.js';
import { PuzzleStorage } from '../src/puzzles/storage.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { FetchLike } from '../src/shared/fetch.js';
import { CHESSCOM_DAILY, CHESSCOM_RANDOM } from './puzzleFixtures.js';

const DAILY_NOW = Date.UTC(2027, 0, 1, 12);
const OFFLINE_FETCH: FetchLike = () => Promise.reject(new Error('network should not be called'));

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-daily-'));
}

function jsonFetch(payload: unknown): FetchLike {
  return () =>
    Promise.resolve(
      new Response(JSON.stringify(payload), {
        headers: { 'content-type': 'application/json' }
      })
    );
}

describe('daily puzzle archive and completions', { tags: ['integration'] }, () => {
  it('lists stored daily puzzles and records signed-in completions across history clears', async () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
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
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const bob = profiles.signup({ username: 'bob', password: 'correct horse' });
      const aliceId = alice.profile.id;
      const bobId = bob.profile.id;

      expect(service.dailyCalendar()).toEqual([]);
      await service.daily();
      expect(service.dailyCalendar()).toEqual([
        { date: '2027-01-01', title: 'The New You', completed: false }
      ]);
      expect(service.dailyCalendar(aliceId)[0]?.completed).toBe(false);

      // Solving the daily records the check mark for that account only.
      expect(service.attempt('chesscom-daily-2027-01-01', 'e8h8', 0, aliceId).correct).toBe(true);
      expect(service.attempt('chesscom-daily-2027-01-01', 'e8h8', 0, bobId).correct).toBe(true);
      const solved = service.attempt('chesscom-daily-2027-01-01', 'f7f8n', 1, aliceId);
      expect(solved.solved).toBe(true);
      expect(service.dailyCalendar(aliceId)[0]?.completed).toBe(true);
      expect(service.dailyCalendar(bobId)[0]?.completed).toBe(false);

      // Clearing attempt history keeps the calendar's completion mark.
      service.clearHistory(aliceId);
      expect(service.dailyCalendar(aliceId)[0]?.completed).toBe(true);

      // Anonymous solves are not stored server-side.
      expect(
        service.attempt('chesscom-daily-2027-01-01', 'e8h8', 0, null, 'client-a').correct
      ).toBe(true);
      expect(
        service.attempt('chesscom-daily-2027-01-01', 'f7f8n', 1, null, 'client-a').solved
      ).toBe(true);
      expect(service.dailyCalendar(aliceId)[0]?.completed).toBe(true);
      expect(service.dailyCalendar(bobId)[0]?.completed).toBe(false);
      expect(service.dailyCalendar()[0]?.completed).toBe(false);
    } finally {
      service.dispose();
      profiles.dispose();
    }

    // The check mark survives a restart.
    const reopened = new PuzzleService({
      dataDir: dir,
      storage: new PuzzleStorage(dir),
      enabled: true,
      log: () => {},
      fetchImpl: OFFLINE_FETCH,
      now: () => DAILY_NOW
    });
    try {
      const reopenedProfiles = new ProfileStore({ dataDir: dir });
      try {
        const aliceId = reopenedProfiles.signin('alice', 'correct horse').profile.id;
        expect(reopened.dailyCalendar(aliceId)[0]?.completed).toBe(true);
      } finally {
        reopenedProfiles.dispose();
      }
    } finally {
      reopened.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves a stored past daily and rejects missing, future, or malformed dates', async () => {
    const dir = tempDir();
    const calls: string[] = [];
    const answer = jsonFetch(CHESSCOM_DAILY);
    const fetchImpl: FetchLike = (url) => {
      calls.push(url);
      return answer(url);
    };
    const storage = new PuzzleStorage(dir);
    const service = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      log: () => {},
      fetchImpl,
      now: () => DAILY_NOW
    });
    try {
      await service.daily();
      expect(calls).toHaveLength(1);

      // Today's stored copy answers without another request.
      const today = await service.daily({ date: '2027-01-01' });
      expect(today.puzzle.id).toBe('chesscom-daily-2027-01-01');
      expect(calls).toHaveLength(1);

      await expect(service.daily({ date: '2026-12-31' })).rejects.toThrow(
        /No daily puzzle is stored for 2026-12-31/u
      );
      await expect(service.daily({ date: '2027-01-02' })).rejects.toThrow(
        /not been published yet/u
      );
      await expect(service.daily({ date: '2027-02-30' })).rejects.toThrow(/not a calendar date/u);
      expect(calls).toHaveLength(1);
    } finally {
      service.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keys a random past puzzle by its date so the daily archive can reopen it', async () => {
    const dir = tempDir();
    const calls: string[] = [];
    const routes: Readonly<Record<string, unknown>> = {
      'https://api.chess.com/pub/puzzle/random': CHESSCOM_RANDOM,
      'https://api.chess.com/pub/puzzle': CHESSCOM_DAILY
    };
    const fetchImpl: FetchLike = (url) => {
      calls.push(url);
      return jsonFetch(routes[url])(url);
    };
    const storage = new PuzzleStorage(dir);
    const service = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      log: () => {},
      fetchImpl,
      now: () => DAILY_NOW
    });
    try {
      const random = await service.random();
      expect(random.puzzle.id).toBe('chesscom-daily-2013-07-08');

      const reopened = await service.daily({ date: '2013-07-08' });
      expect(reopened.puzzle.id).toBe(random.puzzle.id);
      expect(reopened.meta.title).toBe('The Right Pieces At The Right Time');
      expect(calls).toEqual(['https://api.chess.com/pub/puzzle/random']);

      await service.daily();
      expect(service.dailyCalendar().map((day) => day.date)).toEqual(['2013-07-08', '2027-01-01']);
      expect(service.dailyCalendar().map((day) => day.title)).toEqual([
        'The Right Pieces At The Right Time',
        'The New You'
      ]);
    } finally {
      service.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
