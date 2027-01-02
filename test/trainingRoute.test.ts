import { describe, expect, it } from 'vitest';

import { UserError } from '../src/errors.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { TrainingPlan } from '../src/shared/training.js';
import type { TrainingPlanRoutes } from '../src/training/service.js';
import { sessionCookie, startServer } from './appServer.js';

const PLAN: TrainingPlan = {
  profileId: 'p1',
  platform: 'chesscom',
  username: 'AliceGM',
  generatedAt: 999,
  summary:
    'Alice, this plan builds your tactics & blunder reduction from your 10 recent games on Chess.com.',
  focusAreas: [
    {
      id: 'tactics',
      title: 'Tactics & blunder reduction',
      reason: 'Your reviews show 4 blunders.',
      priority: 'high',
      activities: [
        {
          title: 'Tactics puzzles',
          description: 'Spend 15 minutes on puzzles.',
          href: '/puzzles'
        }
      ]
    }
  ],
  weeklyPlan: [
    {
      day: 'Monday',
      focus: 'Tactics & blunder reduction',
      activity: 'Tactics puzzles',
      minutes: 30,
      href: '/puzzles'
    }
  ],
  milestones: [{ id: 'tactics-puzzles', title: 'Solve 20 tactics puzzles', target: '20 puzzles' }]
};

interface PlanCall {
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

describe('training plan route', { tags: ['integration'] }, () => {
  it('requires a signed-in session', async () => {
    const profiles = new ProfileStore();
    const server = await startServer({
      profiles,
      training: { plan: () => Promise.resolve(PLAN) }
    });
    try {
      const response = await fetch(`${server.base}/api/training-plan`);
      expect(response.status).toBe(401);
    } finally {
      await server.close();
    }
  });

  it('answers with the signed-in account plan and passes the query through', async () => {
    const profiles = new ProfileStore();
    const calls: PlanCall[] = [];
    const training: TrainingPlanRoutes = {
      plan: (profileId, platform, options) => {
        calls.push({ profileId, platform: platform ?? null, refresh: options?.refresh });
        return Promise.resolve(PLAN);
      }
    };
    const server = await startServer({ profiles, training });
    try {
      const account = await signUp(server.base);
      const response = await fetch(`${server.base}/api/training-plan?platform=chesscom&refresh=1`, {
        headers: { Cookie: account.cookie }
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { plan: TrainingPlan };
      expect(body.plan).toEqual(PLAN);
      expect(calls).toEqual([{ profileId: account.id, platform: 'chesscom', refresh: true }]);
    } finally {
      await server.close();
    }
  });

  it('rejects an unknown platform and maps a missing link to a 400', async () => {
    const profiles = new ProfileStore();
    const training: TrainingPlanRoutes = {
      plan: () => {
        return Promise.reject(
          new UserError(
            'Link a Chess.com or Lichess account in your profile to build your training plan.'
          )
        );
      }
    };
    const server = await startServer({ profiles, training });
    try {
      const account = await signUp(server.base);
      const unknown = await fetch(`${server.base}/api/training-plan?platform=chess24`, {
        headers: { Cookie: account.cookie }
      });
      expect(unknown.status).toBe(400);
      expect(((await unknown.json()) as { error: string }).error).toMatch(/Unknown platform/u);

      const missing = await fetch(`${server.base}/api/training-plan`, {
        headers: { Cookie: account.cookie }
      });
      expect(missing.status).toBe(400);
      expect(((await missing.json()) as { error: string }).error).toMatch(/Link a Chess\.com/u);
    } finally {
      await server.close();
    }
  });

  it('answers 503 when training plans are disabled', async () => {
    const profiles = new ProfileStore();
    const server = await startServer({ profiles, training: null });
    try {
      const response = await fetch(`${server.base}/api/training-plan`);
      expect(response.status).toBe(503);
    } finally {
      await server.close();
    }
  });
});
