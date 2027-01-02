import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';

import { createMcpServer } from '../src/mcp.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { TrainingPlan } from '../src/shared/training.js';
import { GameStore } from '../src/store.js';
import type { TrainingPlanRoutes } from '../src/training/service.js';
import { textOf } from './mcpResult.js';

const PLAN: TrainingPlan = {
  profileId: 'p1',
  platform: 'lichess',
  username: 'alice',
  generatedAt: 999,
  summary:
    'Alice, this plan builds your tactics & blunder reduction from your 4 recent games on Lichess.',
  focusAreas: [
    {
      id: 'tactics',
      title: 'Tactics & blunder reduction',
      reason: 'Your reviews show 4 blunders and 1 miss across 2 reviewed games.',
      priority: 'high',
      activities: [
        {
          title: 'Tactics puzzles',
          description: 'Spend 15 minutes on fork, pin, and mate-in-2 puzzles.',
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
    },
    { day: 'Sunday', focus: 'Rest', activity: 'Take a light day.', minutes: 10 }
  ],
  milestones: [{ id: 'tactics-puzzles', title: 'Solve 20 tactics puzzles', target: '20 puzzles' }]
};

describe('training_plan MCP tool', { tags: ['integration'] }, () => {
  it('returns the plan for the profile and linked platform', async () => {
    const profiles = new ProfileStore();
    const auth = profiles.signup({ username: 'alice', password: 'correct horse' });
    const store = new GameStore({ profiles, autoTick: false });
    const requests: {
      profileId: string;
      platform: string | null | undefined;
      refresh: boolean | undefined;
    }[] = [];
    const training: TrainingPlanRoutes = {
      plan: (profileId, platform, options) => {
        requests.push({ profileId, platform, refresh: options?.refresh });
        return Promise.resolve(PLAN);
      }
    };
    const handler = createMcpHandler(() =>
      createMcpServer(store, null, profiles, null, null, null, null, null, null, training)
    );
    const transport = new StreamableHTTPClientTransport(new URL('http://test.local/mcp'), {
      fetch: (url, init) => handler.fetch(new Request(url, init))
    });
    const client = new Client(
      { name: 'vitest', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(transport);
    try {
      const result = await client.callTool({
        name: 'training_plan',
        arguments: { profile_token: auth.sessionToken, platform: 'lichess', refresh: true }
      });
      const text = textOf(result);

      expect(requests).toEqual([
        { profileId: auth.profile.id, platform: 'lichess', refresh: true }
      ]);
      expect(text).toContain('Training plan for @alice on Lichess');
      expect(text).toContain('Focus areas (1):');
      expect(text).toContain('Tactics & blunder reduction [high]');
      expect(text).toContain('Tactics puzzles (/puzzles)');
      expect(text).toContain('Weekly plan:');
      expect(text).toContain('Monday (30 min) — Tactics & blunder reduction: Tactics puzzles');
      expect(text).toContain('Milestones:');
      expect(text).toContain('Solve 20 tactics puzzles (target: 20 puzzles)');
    } finally {
      await client.close();
      await handler.close();
      store.dispose();
    }
  });
});
