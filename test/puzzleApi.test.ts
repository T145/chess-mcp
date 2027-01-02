import { describe, expect, it } from 'vitest';

import { UserError } from '../src/errors.js';
import type { PuzzleRoutes } from '../src/server/app.js';
import type {
  ChessComPuzzleResponse,
  PuzzleAttemptResult,
  PuzzleHistoryEntry,
  PuzzleQuery,
  PuzzleStatus,
  PuzzleView
} from '../src/shared/puzzles.js';
import { sessionCookie, startServer } from './appServer.js';
import { PUZZLE, READY } from './puzzleFixtures.js';

async function post<T>(
  base: string,
  path: string,
  body: unknown
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: (await response.json()) as T };
}

function fakeRoutes(overrides: Partial<PuzzleRoutes> = {}): {
  routes: PuzzleRoutes;
  retries: () => number;
} {
  let retries = 0;
  const routes: PuzzleRoutes = {
    statusInfo: () => ({ ...READY, source: READY.source ? { ...READY.source } : null }),
    retry: () => {
      retries += 1;
    },
    next: () => PUZZLE,
    attempt: (id, move, step): PuzzleAttemptResult => ({
      correct: id === 'p1' && move === 'a1a8',
      solved: id === 'p1' && move === 'a1a8',
      step: step + (move === 'a1a8' ? 1 : 0),
      fen: PUZZLE.fen,
      lastMove: null,
      message: null,
      rating: null,
      stats: null,
      hinted: false
    }),
    ...overrides
  };
  return { routes, retries: () => retries };
}

describe('puzzle API', { tags: ['integration'] }, () => {
  it('serves status, filters next, checks moves, and retries installs', async () => {
    let seen: Readonly<PuzzleQuery> | undefined;
    const fake = fakeRoutes({
      next: (query) => {
        seen = query;
        return PUZZLE;
      }
    });
    const server = await startServer({ puzzles: fake.routes });
    try {
      const status = await fetch(`${server.base}/api/puzzles`);
      expect(status.status).toBe(200);
      const statusBody = (await status.json()) as { puzzles: PuzzleStatus };
      expect(statusBody.puzzles.phase).toBe('ready');

      const next = await fetch(`${server.base}/api/puzzles/next?rating=1200&theme=mateIn1`);
      expect(next.status).toBe(200);
      expect(((await next.json()) as { puzzle: PuzzleView }).puzzle.id).toBe('p1');
      expect(seen).toEqual({ rating: 1200, theme: 'mateIn1' });

      const solved = await post<PuzzleAttemptResult>(server.base, '/api/puzzles/p1/attempt', {
        move: 'a1a8',
        step: 0
      });
      expect(solved.status).toBe(200);
      expect(solved.body.correct).toBe(true);
      expect(solved.body.solved).toBe(true);

      const invalid = await post<{ error: string }>(server.base, '/api/puzzles/p1/attempt', {
        move: 'not-a-move',
        step: 0
      });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toContain('Invalid request');

      const install = await fetch(`${server.base}/api/puzzles/install`, { method: 'POST' });
      expect(install.status).toBe(202);
      expect(fake.retries()).toBe(1);
    } finally {
      await server.close();
    }
  });

  it('serves progressive hints and validates their step', async () => {
    let seen: { id: string; step: number; profileId?: string | null } | null = null;
    const fake = fakeRoutes({
      hint: (id, step, profileId) => {
        seen = { id, step, profileId: profileId ?? null };
        return { step, level: 1, text: 'Move the rook on a1.', from: 'a1' };
      }
    });
    const server = await startServer({ puzzles: fake.routes });
    try {
      const response = await post<{ hint: { level: number; text: string; from: string } }>(
        server.base,
        '/api/puzzles/p1/hint',
        { step: 0 }
      );
      expect(response.status).toBe(200);
      expect(response.body.hint).toEqual({
        step: 0,
        level: 1,
        text: 'Move the rook on a1.',
        from: 'a1'
      });
      expect(seen).toEqual({ id: 'p1', step: 0, profileId: null });

      const invalid = await post<{ error: string }>(server.base, '/api/puzzles/p1/hint', {
        step: -1
      });
      expect(invalid.status).toBe(400);
    } finally {
      await server.close();
    }
  });

  it('reports 503 for hints when the service does not offer them', async () => {
    const server = await startServer();
    try {
      const response = await post<{ error: string }>(server.base, '/api/puzzles/p1/hint', {
        step: 0
      });
      expect(response.status).toBe(503);
    } finally {
      await server.close();
    }
  });

  it('answers 503 while the index is not ready', async () => {
    const fake = fakeRoutes({
      statusInfo: () => ({ ...READY, phase: 'idle', count: 0 })
    });
    const server = await startServer({ puzzles: fake.routes });
    try {
      const next = await fetch(`${server.base}/api/puzzles/next`);
      expect(next.status).toBe(503);
    } finally {
      await server.close();
    }
  });

  it('serves the Chess.com daily and random puzzles, including past dates', async () => {
    const calls: (Readonly<{ refresh?: boolean; date?: string }> | undefined)[] = [];
    const response: ChessComPuzzleResponse = {
      puzzle: { ...PUZZLE, id: 'chesscom-daily-2027-01-01', rating: null, source: 'chesscom' },
      meta: {
        title: 'The New You',
        url: 'https://www.chess.com/daily/2027-01-01',
        publishTime: 1_798_790_400_000,
        imageUrl: null
      }
    };
    const fake = fakeRoutes({
      daily: (options) => {
        calls.push(options);
        return Promise.resolve(response);
      },
      random: () =>
        Promise.resolve({
          ...response,
          puzzle: { ...response.puzzle, id: 'chesscom-daily-2013-07-08' }
        })
    });
    const server = await startServer({ puzzles: fake.routes });
    try {
      const daily = await fetch(`${server.base}/api/puzzles/daily`);
      expect(daily.status).toBe(200);
      expect(await daily.json()).toEqual(response);

      const dated = await fetch(`${server.base}/api/puzzles/daily?date=2026-12-31`);
      expect(dated.status).toBe(200);

      const refreshed = await fetch(`${server.base}/api/puzzles/daily?refresh=1`);
      expect(refreshed.status).toBe(200);
      expect(calls).toEqual([{}, { date: '2026-12-31' }, { refresh: true }]);

      const random = await fetch(`${server.base}/api/puzzles/random`);
      expect(random.status).toBe(200);
      expect(((await random.json()) as ChessComPuzzleResponse).puzzle.id).toBe(
        'chesscom-daily-2013-07-08'
      );
    } finally {
      await server.close();
    }
  });

  it('serves the daily puzzle calendar with the signed-in account completion marks', async () => {
    const seenProfiles: (string | null | undefined)[] = [];
    const fake = fakeRoutes({
      dailyCalendar: (profileId) => {
        seenProfiles.push(profileId);
        return [{ date: '2027-01-01', title: 'The New You', completed: profileId !== null }];
      }
    });
    const server = await startServer({ puzzles: fake.routes });
    try {
      const anonymous = await fetch(`${server.base}/api/puzzles/daily/calendar`);
      expect(anonymous.status).toBe(200);
      expect(await anonymous.json()).toEqual({
        days: [{ date: '2027-01-01', title: 'The New You', completed: false }]
      });

      const signup = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'calendar', password: 'correct horse' })
      });
      const cookie = sessionCookie(signup);
      const signedIn = await fetch(`${server.base}/api/puzzles/daily/calendar`, {
        headers: { Cookie: cookie }
      });
      expect(await signedIn.json()).toEqual({
        days: [{ date: '2027-01-01', title: 'The New You', completed: true }]
      });
      expect(seenProfiles[0]).toBeNull();
      expect(seenProfiles[1]).toEqual(expect.any(String));
    } finally {
      await server.close();
    }
  });

  it('answers 503 for Chess.com puzzles when the service does not offer them', async () => {
    const server = await startServer({ puzzles: fakeRoutes().routes });
    try {
      expect((await fetch(`${server.base}/api/puzzles/daily`)).status).toBe(503);
      expect((await fetch(`${server.base}/api/puzzles/random`)).status).toBe(503);
    } finally {
      await server.close();
    }
  });

  it('serves signed-in history and clears it, empty while signed out', async () => {
    const entry: PuzzleHistoryEntry = {
      id: 1,
      puzzleId: 'p1',
      puzzleRating: 800,
      themes: ['mateIn1'],
      solved: true,
      score: 1,
      steps: 1,
      hints: 0,
      ratingDelta: 12,
      createdAt: 1_700_000_000_000
    };
    const limits: (number | undefined)[] = [];
    const cleared: string[] = [];
    const fake = fakeRoutes({
      history: (_profileId, limit) => {
        limits.push(limit);
        return [entry];
      },
      clearHistory: (profileId) => {
        cleared.push(profileId);
      }
    });
    const server = await startServer({ puzzles: fake.routes });
    try {
      const anonymous = await fetch(`${server.base}/api/puzzles/history`);
      expect(anonymous.status).toBe(200);
      expect(await anonymous.json()).toEqual({ history: [] });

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

      const listed = await fetch(`${server.base}/api/puzzles/history?limit=5`, {
        headers: { Cookie: cookie }
      });
      expect(listed.status).toBe(200);
      expect(await listed.json()).toEqual({ history: [entry] });
      expect(limits).toEqual([5]);

      // An invalid limit falls back to the service default.
      await fetch(`${server.base}/api/puzzles/history?limit=0`, { headers: { Cookie: cookie } });
      expect(limits).toEqual([5, undefined]);

      const clearedResponse = await fetch(`${server.base}/api/puzzles/history`, {
        method: 'DELETE',
        headers: { Cookie: cookie }
      });
      expect(clearedResponse.status).toBe(200);
      expect(await clearedResponse.json()).toEqual({ history: [] });
      expect(cleared).toHaveLength(1);
    } finally {
      await server.close();
    }
  });

  it('reports 503 for clearing history when the service does not offer it', async () => {
    const server = await startServer({ puzzles: fakeRoutes().routes });
    try {
      const response = await fetch(`${server.base}/api/puzzles/history`, { method: 'DELETE' });
      expect(response.status).toBe(503);
    } finally {
      await server.close();
    }
  });

  it('turns a Chess.com failure into a user error response', async () => {
    const fake = fakeRoutes({
      daily: () =>
        Promise.reject(new UserError('Chess.com answered HTTP 500 for the daily puzzle.'))
    });
    const server = await startServer({ puzzles: fake.routes });
    try {
      const response = await fetch(`${server.base}/api/puzzles/daily`);
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toContain('HTTP 500');
    } finally {
      await server.close();
    }
  });

  it('reports disabled when the server has no puzzle service', async () => {
    const server = await startServer();
    try {
      const status = await fetch(`${server.base}/api/puzzles`);
      expect(status.status).toBe(200);
      expect(((await status.json()) as { puzzles: PuzzleStatus }).puzzles.phase).toBe('disabled');

      const install = await fetch(`${server.base}/api/puzzles/install`, { method: 'POST' });
      expect(install.status).toBe(503);
    } finally {
      await server.close();
    }
  });
});
