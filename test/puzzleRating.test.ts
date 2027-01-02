import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { PuzzleRoutes } from '../src/server/app.js';
import { openDatabase } from '../src/database.js';
import type { StoredPuzzle } from '../src/puzzles/core.js';
import {
  expectedScore,
  kFactor,
  updateRating,
  PUZZLE_RATING_START
} from '../src/puzzles/rating.js';
import { PuzzleProgressStore } from '../src/puzzles/progress.js';
import { PuzzleRatingStore, type PuzzleRatingStoreLike } from '../src/puzzles/ratingStore.js';
import { PuzzleService } from '../src/puzzles/service.js';
import { PuzzleStorage } from '../src/puzzles/storage.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { PuzzleAttemptResult, PuzzleQuery, PuzzleRating } from '../src/shared/puzzles.js';
import { sessionCookie, startServer } from './appServer.js';
import { PUZZLE, READY, samplePuzzle } from './puzzleFixtures.js';

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'chess-mcp-rating-'));
}

describe('ELO exchange', { tags: ['integration'] }, () => {
  it('scores equal ratings as a coin flip', () => {
    expect(expectedScore(1200, 1200)).toBeCloseTo(0.5, 10);
    expect(expectedScore(1200, 1760)).toBeCloseTo(0.0383, 3);
    expect(expectedScore(1760, 1200)).toBeCloseTo(0.9617, 3);
  });

  it('uses a provisional K-factor until 30 rated attempts, then settles', () => {
    expect(kFactor(0)).toBe(40);
    expect(kFactor(29)).toBe(40);
    expect(kFactor(30)).toBe(20);
    expect(kFactor(400)).toBe(20);
  });

  it('moves equal ratings by half the K-factor', () => {
    const win = updateRating({ rating: 1200, games: 0, opponent: 1200, score: 1 });
    expect(win).toEqual({ before: 1200, after: 1220, delta: 20 });
    const loss = updateRating({ rating: 1200, games: 0, opponent: 1200, score: 0 });
    expect(loss).toEqual({ before: 1200, after: 1180, delta: -20 });
  });

  it('never drops below the floor and rewards upsets more than expected wins', () => {
    const floor = updateRating({ rating: 100, games: 100, opponent: 3000, score: 0 });
    expect(floor.after).toBe(100);
    const upset = updateRating({ rating: 1200, games: 0, opponent: 1760, score: 1 });
    expect(upset.delta).toBeGreaterThan(30);
    const expectedWin = updateRating({ rating: 1760, games: 0, opponent: 1200, score: 1 });
    expect(expectedWin.delta).toBeLessThan(10);
  });

  it('softens the penalty for partial completion', () => {
    const fullMiss = updateRating({ rating: 1200, games: 0, opponent: 1000, score: 0 });
    const halfMiss = updateRating({ rating: 1200, games: 0, opponent: 1000, score: 0.5 });
    expect(halfMiss.delta).toBe(-10);
    expect(fullMiss.delta).toBe(-30);
    expect(halfMiss.delta).toBeGreaterThan(fullMiss.delta);
  });

  it('never lets a missed puzzle gain rating', () => {
    // Scoring half of a puzzle rated far above you is still a miss.
    const farMiss = updateRating({ rating: 1200, games: 0, opponent: 1760, score: 0.5 });
    expect(farMiss.delta).toBe(0);
    expect(farMiss.after).toBe(1200);
  });
});

describe('PuzzleRatingStore', { tags: ['integration'] }, () => {
  it('rates wins and losses and never rates the same puzzle twice', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    const store = new PuzzleRatingStore(dir);
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;

      expect(store.rating(aliceId)).toEqual({ rating: PUZZLE_RATING_START, games: 0 });

      const win = store.record(aliceId, { puzzleId: 'p1', puzzleRating: 1200, score: 1 });
      expect(win).toEqual({
        rating: 1220,
        games: 1,
        before: 1200,
        delta: 20,
        puzzleRating: 1200,
        score: 1,
        hinted: false
      });

      // A replay of the same puzzle is ignored.
      expect(store.record(aliceId, { puzzleId: 'p1', puzzleRating: 1200, score: 0 })).toBeNull();
      expect(store.rating(aliceId)).toEqual({ rating: 1220, games: 1 });

      // Losing from 1220 (provisional K=40, equal opponent) is -21.
      const loss = store.record(aliceId, { puzzleId: 'p2', puzzleRating: 1200, score: 0 });
      expect(loss?.before).toBe(1220);
      expect(loss?.delta).toBe(-21);
      expect(loss?.score).toBe(0);
      expect(store.rating(aliceId)).toEqual({ rating: 1199, games: 2 });
    } finally {
      store.close();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists ratings across reopen and cascades with the account', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    let store: PuzzleRatingStore | null = new PuzzleRatingStore(dir);
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      store.record(aliceId, { puzzleId: 'p1', puzzleRating: 1500, score: 1 });
      store.close();

      store = new PuzzleRatingStore(dir);
      expect(store.rating(aliceId).games).toBe(1);

      // Deleting the account row cascades to the rating tables.
      const db = openDatabase(dir);
      try {
        db.prepare<[string]>('DELETE FROM accounts WHERE id = ?').run(aliceId);
        const ratings = db
          .prepare<[], { total: number }>('SELECT COUNT(*) AS total FROM puzzle_ratings')
          .get();
        const attempts = db
          .prepare<[], { total: number }>('SELECT COUNT(*) AS total FROM puzzle_attempts')
          .get();
        expect(ratings?.total).toBe(0);
        expect(attempts?.total).toBe(0);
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
function fakePuzzles(accountRating: PuzzleRating | null): {
  routes: PuzzleRoutes;
  seen: PuzzleQuery[];
  skips: (string | null | undefined)[];
} {
  const seen: PuzzleQuery[] = [];
  const skips: (string | null | undefined)[] = [];
  const routes: PuzzleRoutes = {
    statusInfo: () => ({ ...READY, source: READY.source ? { ...READY.source } : null }),
    retry: () => {},
    next: (query = {}, skipAttemptedBy) => {
      seen.push(query);
      skips.push(skipAttemptedBy);
      return PUZZLE;
    },
    attempt: (id, move, step, profileId): PuzzleAttemptResult => {
      const won = id === 'p1' && move === 'a1a8';
      return {
        correct: won,
        solved: won,
        step: step + (won ? 1 : 0),
        fen: PUZZLE.fen,
        lastMove: null,
        message: won ? 'Solved!' : null,
        rating:
          won && profileId
            ? {
                rating: 1468,
                games: 13,
                before: 1456,
                delta: 12,
                puzzleRating: 800,
                score: 1,
                hinted: false
              }
            : null,
        stats: null,
        hinted: false
      };
    },
    rating: () => accountRating
  };
  return { routes, seen, skips };
}

describe('PuzzleService rating', { tags: ['integration'] }, () => {
  it('leaves anonymous attempts unrated and rates signed-in outcomes once', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const bob = profiles.signup({ username: 'bob', password: 'correct horse' });
      const aliceId = alice.profile.id;
      const bobId = bob.profile.id;

      // Anonymous wrong move is checked but never rated or recorded.
      const anonymous = service.attempt('00sHx', 'h2h4', 0);
      expect(anonymous.correct).toBe(false);
      expect(anonymous.rating).toBeNull();
      expect(service.rating(aliceId)?.games).toBe(0);

      // Alice misses at move 1 of 2: full-miss score of 0.
      const miss = service.attempt('00sHx', 'h2h4', 0, aliceId);
      expect(miss.rating?.delta).toBeLessThan(0);
      expect(miss.rating?.games).toBe(1);
      expect(miss.rating?.score).toBe(0);

      // She solves it afterwards; the earlier miss already used the one rating.
      expect(service.attempt('00sHx', 'a2e6', 0, aliceId).rating).toBeNull();
      const solved = service.attempt('00sHx', 'f7f8', 1, aliceId);
      expect(solved.solved).toBe(true);
      expect(solved.rating).toBeNull();
      expect(service.rating(aliceId)?.games).toBe(1);

      // Bob solves cleanly: correct move first, then the winning move.
      const step = service.attempt('00sHx', 'a2e6', 0, bobId);
      expect(step.correct).toBe(true);
      // A correct but not-yet-solved move leaves the rating untouched.
      expect(step.rating).toBeNull();
      const win = service.attempt('00sHx', 'f7f8', 1, bobId);
      expect(win.solved).toBe(true);
      expect(win.rating?.before).toBe(PUZZLE_RATING_START);
      expect(win.rating?.delta).toBeGreaterThan(0);
      expect(win.rating?.games).toBe(1);
      expect(win.rating?.puzzleRating).toBe(1760);
      expect(win.rating?.score).toBe(1);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('softens the penalty by the fraction of solution moves completed', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    // An easier copy of the sample puzzle so a partial miss still loses a little.
    const easy: StoredPuzzle = { ...samplePuzzle(), id: 'eq1000', rating: 1000 };
    storage.insertMany([easy]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const full = profiles.signup({ username: 'dave', password: 'correct horse' });
      const partial = profiles.signup({ username: 'erin', password: 'correct horse' });
      const fullId = full.profile.id;
      const partialId = partial.profile.id;

      // Full miss at move 1: -30 against a 1000 puzzle.
      const miss = service.attempt('eq1000', 'h2h4', 0, fullId);
      expect(miss.rating?.score).toBe(0);
      expect(miss.rating?.delta).toBe(-30);

      // Half miss after the first solver move: -10.
      expect(service.attempt('eq1000', 'a2e6', 0, partialId).rating).toBeNull();
      const half = service.attempt('eq1000', 'h2h4', 1, partialId);
      expect(half.correct).toBe(false);
      expect(half.rating?.score).toBe(0.5);
      expect(half.rating?.delta).toBe(-10);
      expect(service.rating(partialId)?.games).toBe(1);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('halves the rating score when a hint was used', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    const easy: StoredPuzzle = { ...samplePuzzle(), id: 'eq1000', rating: 1000 };
    storage.insertMany([easy]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const clean = profiles.signup({ username: 'frank', password: 'correct horse' });
      const hinted = profiles.signup({ username: 'grace', password: 'correct horse' });
      const miss = profiles.signup({ username: 'heidi', password: 'correct horse' });

      const cleanFirst = service.attempt('eq1000', 'a2e6', 0, clean.profile.id);
      expect(cleanFirst.hinted).toBe(false);
      const cleanWin = service.attempt('eq1000', 'f7f8', 1, clean.profile.id);
      expect(cleanWin.rating?.score).toBe(1);
      expect(cleanWin.rating?.hinted).toBe(false);
      expect(cleanWin.rating?.delta).toBe(10);

      const firstHint = service.hint('eq1000', 0, hinted.profile.id);
      expect(firstHint.level).toBe(1);
      const secondHint = service.hint('eq1000', 0, hinted.profile.id);
      expect(secondHint.level).toBe(2);
      expect(service.hint('eq1000', 0, hinted.profile.id).level).toBe(2);

      const hintedFirst = service.attempt('eq1000', 'a2e6', 0, hinted.profile.id);
      expect(hintedFirst.hinted).toBe(true);
      const hintedWin = service.attempt('eq1000', 'f7f8', 1, hinted.profile.id);
      expect(hintedWin.hinted).toBe(true);
      expect(hintedWin.rating?.hinted).toBe(true);
      expect(hintedWin.rating?.score).toBe(0.5);
      // At equal-ish ratings the half score turns a gain into a small loss.
      expect(hintedWin.rating?.delta).toBe(-10);
      expect(hintedWin.rating?.delta).toBeLessThan(cleanWin.rating?.delta ?? 0);

      // A hinted miss keeps the partial-credit fraction, halved as well.
      service.hint('eq1000', 0, miss.profile.id);
      expect(service.attempt('eq1000', 'a2e6', 0, miss.profile.id).rating).toBeNull();
      const hintedMiss = service.attempt('eq1000', 'h2h4', 1, miss.profile.id);
      expect(hintedMiss.rating?.hinted).toBe(true);
      expect(hintedMiss.rating?.score).toBe(0.25);
      expect(hintedMiss.rating?.delta).toBe(-20);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PuzzleService hints', { tags: ['integration'] }, () => {
  it('requires the verified frontier and scopes hints per solver', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const alice = profiles.signup({ username: 'ivan', password: 'correct horse' });
      const aliceId = alice.profile.id;
      expect(() => service.hint('00sHx', 1, aliceId)).toThrow(/in order/u);

      const first = service.hint('00sHx', 0, aliceId);
      expect(first.from).toBe('a2');
      expect(service.hint('00sHx', 0, null, 'client-a').from).toBe('a2');

      // The hint was recorded for the account, not for other solvers.
      expect(service.attempt('00sHx', 'a2e6', 0, aliceId).hinted).toBe(true);
      expect(service.attempt('00sHx', 'a2e6', 0, null, 'client-b').hinted).toBe(false);
      expect(service.attempt('00sHx', 'a2e6', 0, null, 'client-a').hinted).toBe(true);

      expect(() => service.hint('missing', 0, aliceId)).toThrow(/not found/u);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resets the hint level per step and penalises a signed-in solve after an anonymous hint', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    const easy: StoredPuzzle = { ...samplePuzzle(), id: 'eq1000', rating: 1000 };
    storage.insertMany([easy]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const judy = profiles.signup({ username: 'judy', password: 'correct horse' });
      const judyId = judy.profile.id;
      expect(service.hint('eq1000', 0, judyId).level).toBe(1);
      expect(service.hint('eq1000', 0, judyId).level).toBe(2);
      // Solving the step starts a fresh hint level on the next move.
      expect(service.attempt('eq1000', 'a2e6', 0, judyId).hinted).toBe(true);
      expect(service.hint('eq1000', 1, judyId).level).toBe(1);
      expect(service.attempt('eq1000', 'f7f8', 1, judyId).rating?.score).toBe(0.5);
      // The settled attempt cleared the hint budget for a fresh replay.
      expect(service.hint('eq1000', 0, judyId).level).toBe(1);

      // An anonymous hint on this browser still penalises a signed-in solve.
      const karl = profiles.signup({ username: 'karl', password: 'correct horse' });
      const karlId = karl.profile.id;
      service.hint('eq1000', 0, null, 'shared-client');
      expect(service.attempt('eq1000', 'a2e6', 0, karlId, 'shared-client').hinted).toBe(true);
      const solved = service.attempt('eq1000', 'f7f8', 1, karlId, 'shared-client');
      expect(solved.rating?.score).toBe(0.5);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PuzzleProgressStore', { tags: ['integration'] }, () => {
  it('keeps account progress across reopen, scopes anonymous progress, and cascades', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    let store: PuzzleProgressStore | null = new PuzzleProgressStore(dir);
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      const solver = { profileId: aliceId, clientKey: '' };
      expect(store.step(solver, 'p1')).toBe(0);
      store.advance(solver, 'p1', 1);
      // Replaying an earlier step never rolls the frontier back.
      store.advance(solver, 'p1', 1);
      store.close();

      store = new PuzzleProgressStore(dir);
      expect(store.step(solver, 'p1')).toBe(1);
      // Another account, another puzzle, and another address all start fresh.
      expect(store.step({ profileId: 'someone-else', clientKey: '' }, 'p1')).toBe(0);
      expect(store.step({ profileId: aliceId, clientKey: '' }, 'p2')).toBe(0);
      store.advance({ profileId: null, clientKey: 'client-a' }, 'p1', 2);
      expect(store.step({ profileId: null, clientKey: 'client-a' }, 'p1')).toBe(2);
      expect(store.step({ profileId: null, clientKey: 'client-b' }, 'p1')).toBe(0);

      // Hints are counted per solver and survive a reopen.
      expect(store.hints(solver, 'p1')).toBe(0);
      expect(store.recordHint(solver, 'p1')).toBe(1);
      expect(store.recordHint(solver, 'p1')).toBe(2);
      expect(store.hints(solver, 'p1')).toBe(2);
      expect(store.hints({ profileId: 'someone-else', clientKey: '' }, 'p1')).toBe(0);
      expect(store.recordHint({ profileId: null, clientKey: 'client-a' }, 'p1')).toBe(1);
      expect(store.hints({ profileId: null, clientKey: 'client-a' }, 'p1')).toBe(1);
      expect(store.hints({ profileId: null, clientKey: 'client-b' }, 'p1')).toBe(0);
      // Per-step hints reset when the frontier advances; resetHints clears both.
      store.recordHint(solver, 'p3');
      store.recordHint(solver, 'p3');
      expect(store.stepHints(solver, 'p3')).toBe(2);
      expect(store.hints(solver, 'p3')).toBe(2);
      store.advance(solver, 'p3', 1);
      expect(store.stepHints(solver, 'p3')).toBe(0);
      expect(store.hints(solver, 'p3')).toBe(2);
      store.resetHints(solver, 'p3');
      expect(store.hints(solver, 'p3')).toBe(0);
      store.resetHints({ profileId: null, clientKey: 'client-a' }, 'p3');

      // A hint recorded before any move still creates the frontier row at 0.
      expect(store.step(solver, 'p2')).toBe(0);
      store.recordHint(solver, 'p2');
      expect(store.step(solver, 'p2')).toBe(0);
      expect(store.hints(solver, 'p2')).toBe(1);
      store.close();

      store = new PuzzleProgressStore(dir);
      expect(store.hints(solver, 'p1')).toBe(2);
      expect(store.hints(solver, 'p2')).toBe(1);
      store.close();

      const db = openDatabase(dir);
      try {
        db.prepare<[string]>('DELETE FROM accounts WHERE id = ?').run(aliceId);
        const rows = db
          .prepare<[], { total: number }>('SELECT COUNT(*) AS total FROM puzzle_progress')
          .get();
        expect(rows?.total).toBe(0);
      } finally {
        db.close();
      }
    } finally {
      store.close();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('drops only the oldest anonymous entry when the map is full', () => {
    const dir = tempDir();
    const store = new PuzzleProgressStore(dir);
    try {
      // The in-memory map holds 4096 entries, so the 4097th pushes out the first.
      for (let index = 0; index < 4_097; index += 1) {
        store.advance({ profileId: null, clientKey: `client-${index}` }, 'p1', 1);
      }

      expect(store.step({ profileId: null, clientKey: 'client-0' }, 'p1')).toBe(0);
      expect(store.step({ profileId: null, clientKey: 'client-1' }, 'p1')).toBe(1);
      expect(store.step({ profileId: null, clientKey: 'client-4096' }, 'p1')).toBe(1);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PuzzleService move order', { tags: ['integration'] }, () => {
  it('refuses a move from a step the solver never reached', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;

      // The solution is two solver moves, so the second cannot be played first.
      expect(() => service.attempt('00sHx', 'f7f8', 1, aliceId)).toThrow(/in order/u);
      // An anonymous solver cannot use the endpoint to preview that position.
      expect(() => service.attempt('00sHx', 'f7f8', 1, null, '10.0.0.7')).toThrow(/in order/u);
      // The rejected attempts rated nothing and recorded nothing.
      expect(service.rating(aliceId)).toEqual({ rating: PUZZLE_RATING_START, games: 0 });

      // In order, the very same final move solves the puzzle.
      expect(service.attempt('00sHx', 'a2e6', 0, aliceId).correct).toBe(true);
      const solved = service.attempt('00sHx', 'f7f8', 1, aliceId);
      expect(solved.solved).toBe(true);
      expect(solved.rating?.score).toBe(1);
      expect(solved.rating?.delta).toBeGreaterThan(30);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('puzzle selection', { tags: ['integration'] }, () => {
  it('serves unrated puzzles first and repeats only once the pool is spent', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    const base = samplePuzzle();
    const copy: StoredPuzzle = { ...base, id: '00sHy' };
    storage.insertMany([base, copy]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      expect(service.next({ rating: base.rating }, aliceId)?.id).toBeDefined();

      expect(service.attempt('00sHx', 'a2e6', 0, aliceId).correct).toBe(true);
      expect(service.attempt('00sHx', 'f7f8', 1, aliceId).rating?.score).toBe(1);

      // The rated puzzle is not served again while an unrated one is left.
      for (let index = 0; index < 20; index += 1) {
        expect(service.next({ rating: base.rating }, aliceId)?.id).toBe('00sHy');
      }

      // Anonymous callers carry no ledger, so nothing is filtered for them.
      expect(service.next({ rating: base.rating })?.id).toBeDefined();

      // With every puzzle rated the filter relaxes instead of starving the solver.
      expect(service.attempt('00sHy', 'a2e6', 0, aliceId).correct).toBe(true);
      expect(service.attempt('00sHy', 'f7f8', 1, aliceId).rating?.score).toBe(1);
      expect(service.next({ rating: base.rating }, aliceId)).not.toBeNull();
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('puzzle rating failures', { tags: ['integration'] }, () => {
  it('treats every puzzle as unrated when the service has no rating store', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, rating: null });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      expect(service.rating(aliceId)).toBeNull();
      expect(service.attempt('00sHx', 'a2e6', 0, aliceId).correct).toBe(true);
      const solved = service.attempt('00sHx', 'f7f8', 1, aliceId);
      expect(solved.solved).toBe(true);
      expect(solved.rating).toBeNull();
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('puzzle rating failures', { tags: ['integration'] }, () => {
  it('logs and swallows a rating failure instead of failing the move', () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const logs: string[] = [];
    const broken: PuzzleRatingStoreLike = {
      rating: () => ({ rating: PUZZLE_RATING_START, games: 0 }),
      record: () => {
        throw new Error('disk on fire');
      },
      close: () => {}
    };
    const service = new PuzzleService({
      dataDir: dir,
      storage,
      enabled: true,
      rating: broken,
      log: (message) => {
        logs.push(message);
      }
    });
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const aliceId = alice.profile.id;
      expect(service.attempt('00sHx', 'a2e6', 0, aliceId).correct).toBe(true);
      const solved = service.attempt('00sHx', 'f7f8', 1, aliceId);
      expect(solved.solved).toBe(true);
      expect(solved.rating).toBeNull();
      expect(logs.some((line) => line.includes('disk on fire'))).toBe(true);
    } finally {
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('puzzle rating API', { tags: ['integration'] }, () => {
  it('keeps anonymous play unrated and serves signed-in rating flows', async () => {
    const fake = fakePuzzles({ rating: 1456, games: 12 });
    const server = await startServer({ puzzles: fake.routes });
    try {
      // Anonymous callers get null and are never rated.
      const anonRating = await fetch(`${server.base}/api/puzzles/rating`);
      expect(anonRating.status).toBe(200);
      expect(((await anonRating.json()) as { rating: PuzzleRating | null }).rating).toBeNull();

      const anonNext = await fetch(`${server.base}/api/puzzles/next`);
      expect(anonNext.status).toBe(200);
      expect(fake.seen.at(-1)).toEqual({});
      // Anonymous callers have no ledger to filter against.
      expect(fake.skips.at(-1)).toBeNull();

      const anonAttempt = await fetch(`${server.base}/api/puzzles/p1/attempt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ move: 'a1a8', step: 0 })
      });
      expect(((await anonAttempt.json()) as PuzzleAttemptResult).rating).toBeNull();

      // Sign in; the cookie drives every later call.
      const signup = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse' })
      });
      expect(signup.status).toBe(201);
      const account = (await signup.json()) as { profile: { id: string } };
      const cookie = sessionCookie(signup);

      const rated = await fetch(`${server.base}/api/puzzles/rating`, {
        headers: { Cookie: cookie }
      });
      expect(((await rated.json()) as { rating: PuzzleRating | null }).rating).toEqual({
        rating: 1456,
        games: 12
      });

      const attempt = await fetch(`${server.base}/api/puzzles/p1/attempt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ move: 'a1a8', step: 0 })
      });
      const attemptBody = (await attempt.json()) as PuzzleAttemptResult;
      expect(attemptBody.rating?.delta).toBe(12);

      // No rating filter: the server targets the account's rating.
      await fetch(`${server.base}/api/puzzles/next`, { headers: { Cookie: cookie } });
      expect(fake.seen.at(-1)).toEqual({ rating: 1456 });
      // ...and asks the service to hide the puzzles this account already rated.
      expect(fake.skips.at(-1)).toBe(account.profile.id);

      // A theme filter still combines with the account rating.
      await fetch(`${server.base}/api/puzzles/next?theme=mateIn2`, {
        headers: { Cookie: cookie }
      });
      expect(fake.seen.at(-1)).toEqual({ rating: 1456, theme: 'mateIn2' });

      // An explicit rating always wins over the account rating.
      await fetch(`${server.base}/api/puzzles/next?rating=800`, {
        headers: { Cookie: cookie }
      });
      expect(fake.seen.at(-1)).toEqual({ rating: 800 });
      expect(fake.skips.at(-1)).toBe(account.profile.id);
    } finally {
      await server.close();
    }
  });

  it('answers null when signed in but the server exposes no rating', async () => {
    const fake = fakePuzzles(null);
    delete fake.routes.rating;
    const server = await startServer({ puzzles: fake.routes });
    try {
      const signup = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'bob', password: 'correct horse' })
      });
      const cookie = sessionCookie(signup);
      const response = await fetch(`${server.base}/api/puzzles/rating`, {
        headers: { Cookie: cookie }
      });
      expect(((await response.json()) as { rating: PuzzleRating | null }).rating).toBeNull();
    } finally {
      await server.close();
    }
  });

  it('enforces in-order moves over HTTP and rates the solve once', async () => {
    const dir = tempDir();
    const storage = new PuzzleStorage(dir);
    const profiles = new ProfileStore({ dataDir: dir });
    storage.insertMany([samplePuzzle()]);
    const service = new PuzzleService({ dataDir: dir, storage, enabled: true, log: () => {} });
    // The real service and the real account store, so the rating rows satisfy
    // their foreign key to accounts.
    const server = await startServer({ puzzles: service, profiles });
    try {
      const signup = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse' })
      });
      expect(signup.status).toBe(201);
      const cookie = sessionCookie(signup);
      const attempt = (move: string, step: number): Promise<Response> =>
        fetch(`${server.base}/api/puzzles/00sHx/attempt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({ move, step })
        });

      const rated = await fetch(`${server.base}/api/puzzles/rating`, {
        headers: { Cookie: cookie }
      });
      expect(((await rated.json()) as { rating: PuzzleRating | null }).rating).toEqual({
        rating: PUZZLE_RATING_START,
        games: 0
      });

      // The solution's last move cannot be played before the first one.
      const skipped = await attempt('f7f8', 1);
      expect(skipped.status).toBe(400);
      expect(((await skipped.json()) as { error: string }).error).toContain('in order');

      // In order, the same two moves solve it and move the rating exactly once.
      const first = await attempt('a2e6', 0);
      expect(first.status).toBe(200);
      const firstBody = (await first.json()) as PuzzleAttemptResult;
      expect(firstBody.correct).toBe(true);
      expect(firstBody.rating).toBeNull();

      const second = await attempt('f7f8', 1);
      const secondBody = (await second.json()) as PuzzleAttemptResult;
      expect(secondBody.solved).toBe(true);
      expect(secondBody.rating?.score).toBe(1);
      expect(secondBody.rating?.delta).toBeGreaterThan(0);

      // Replaying the finished puzzle never rates it twice.
      const replay = (await (await attempt('f7f8', 1)).json()) as PuzzleAttemptResult;
      expect(replay.rating).toBeNull();
    } finally {
      await server.close();
      service.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
