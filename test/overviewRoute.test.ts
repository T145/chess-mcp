import { describe, expect, it } from 'vitest';

import { UserError } from '../src/errors.js';
import type { PlayerOverviewRoutes } from '../src/profiles/overview.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { PlayerOverview } from '../src/shared/overview.js';
import { startServer, sessionCookie } from './appServer.js';

const OVERVIEW: PlayerOverview = {
  profileId: 'p1',
  platform: 'chesscom',
  username: 'Alice',
  name: 'Alice A.',
  avatarUrl: null,
  joinedAt: 1_600_000_000_000,
  ratings: [{ type: 'blitz', rating: 1450, best: 1500, games: 20, wins: 10, draws: 5, losses: 5 }],
  totals: { games: 4, wins: 2, draws: 1, losses: 1 },
  winPct: 50,
  recentForm: ['W', 'W', 'D', 'L'],
  openings: [{ name: 'Italian Game', count: 2, winPct: 100 }],
  style: { label: 'Tactical attacker', tags: ['short games'], description: 'Plays fast.' },
  resultByColor: {
    white: { games: 2, wins: 1, draws: 1, losses: 0, winPct: 50 },
    black: { games: 2, wins: 1, draws: 0, losses: 1, winPct: 50 }
  },
  averageGameLength: 35,
  terminations: [{ label: 'Resignation', count: 2 }],
  generatedAt: 999
};

interface OverviewCall {
  readonly profileId: string;
  readonly platform: string | null;
  readonly refresh: boolean | undefined;
}

async function signUp(base: string): Promise<{ cookie: string; id: string }> {
  const response = await fetch(`${base}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'correct horse' })
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { profile: { id: string } };
  return { cookie: sessionCookie(response), id: body.profile.id };
}

describe('player overview route', { tags: ['integration'] }, () => {
  it('requires a signed-in session', async () => {
    const profiles = new ProfileStore();
    const server = await startServer({
      profiles,
      overview: { overview: () => Promise.resolve(OVERVIEW) }
    });
    try {
      const response = await fetch(`${server.base}/api/overview`);
      expect(response.status).toBe(401);
      const body = (await response.json()) as { error: string };
      expect(body.error).toMatch(/Sign in/u);
    } finally {
      await server.close();
    }
  });

  it('answers with the signed-in account overview and passes the query through', async () => {
    const profiles = new ProfileStore();
    const calls: OverviewCall[] = [];
    const overview: PlayerOverviewRoutes = {
      overview: (profileId, platform, options) => {
        calls.push({ profileId, platform: platform ?? null, refresh: options?.refresh });
        return Promise.resolve(OVERVIEW);
      }
    };
    const server = await startServer({ profiles, overview });
    try {
      const account = await signUp(server.base);
      const response = await fetch(`${server.base}/api/overview?platform=chesscom&refresh=1`, {
        headers: { Cookie: account.cookie }
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { overview: PlayerOverview };
      expect(body.overview).toEqual(OVERVIEW);
      expect(calls).toEqual([{ profileId: account.id, platform: 'chesscom', refresh: true }]);
    } finally {
      await server.close();
    }
  });

  it('rejects an unknown platform name and maps a missing link to a 400', async () => {
    const profiles = new ProfileStore();
    const overview: PlayerOverviewRoutes = {
      overview: () => {
        return Promise.reject(
          new UserError(
            'Link a Chess.com or Lichess account in your profile to see your player overview.'
          )
        );
      }
    };
    const server = await startServer({ profiles, overview });
    try {
      const account = await signUp(server.base);
      const unknown = await fetch(`${server.base}/api/overview?platform=chess24`, {
        headers: { Cookie: account.cookie }
      });
      expect(unknown.status).toBe(400);
      expect(((await unknown.json()) as { error: string }).error).toMatch(/Unknown platform/u);

      const missing = await fetch(`${server.base}/api/overview`, {
        headers: { Cookie: account.cookie }
      });
      expect(missing.status).toBe(400);
      expect(((await missing.json()) as { error: string }).error).toMatch(/Link a Chess\.com/u);
    } finally {
      await server.close();
    }
  });

  it('answers 503 when the overview service is disabled', async () => {
    const profiles = new ProfileStore();
    const server = await startServer({ profiles, overview: null });
    try {
      const response = await fetch(`${server.base}/api/overview`);
      expect(response.status).toBe(503);
    } finally {
      await server.close();
    }
  });
});
