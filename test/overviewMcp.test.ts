import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';

import { createMcpServer } from '../src/mcp.js';
import type { PlayerOverviewRoutes } from '../src/profiles/overview.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { PlayerOverview } from '../src/shared/overview.js';
import { GameStore } from '../src/store.js';
import { textOf } from './mcpResult.js';

const OVERVIEW: PlayerOverview = {
  profileId: 'p1',
  platform: 'lichess',
  username: 'alice',
  name: 'Alice',
  avatarUrl: null,
  joinedAt: null,
  ratings: [
    { type: 'blitz', rating: 1800, best: null, games: 20, wins: null, draws: null, losses: null }
  ],
  totals: { games: 4, wins: 2, draws: 1, losses: 1 },
  winPct: 50,
  recentForm: ['W', 'D', 'L'],
  openings: [{ name: 'Italian Game', count: 2, winPct: 100 }],
  style: {
    label: 'Versatile all-rounder',
    tags: ['varied openings'],
    description:
      'Plays games of medium length, wins 50% of recent games, and mixes up the openings.'
  },
  resultByColor: {
    white: { games: 2, wins: 1, draws: 1, losses: 0, winPct: 50 },
    black: { games: 2, wins: 1, draws: 0, losses: 1, winPct: 50 }
  },
  averageGameLength: 40,
  terminations: [{ label: 'Resignation', count: 2 }],
  generatedAt: 999
};

describe('player_overview MCP tool', { tags: ['integration'] }, () => {
  it('summarises the linked account for an MCP client', async () => {
    const profiles = new ProfileStore();
    const auth = profiles.signup({ username: 'alice', password: 'correct horse' });
    const store = new GameStore({ profiles, autoTick: false });
    const requests: { profileId: string; platform: string | null | undefined }[] = [];
    const overview: PlayerOverviewRoutes = {
      overview: (profileId, platform) => {
        requests.push({ profileId, platform });
        return Promise.resolve(OVERVIEW);
      }
    };
    const handler = createMcpHandler(() =>
      createMcpServer(store, null, profiles, null, null, null, null, null, overview)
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
        name: 'player_overview',
        arguments: { profile_token: auth.sessionToken, platform: 'lichess' }
      });
      const text = textOf(result);

      expect(requests).toEqual([{ profileId: auth.profile.id, platform: 'lichess' }]);
      expect(text).toContain('Player overview for @alice on Lichess');
      expect(text).toContain('Ratings: blitz 1800 — 20 games');
      expect(text).toContain('Recent games: 4 (2W/1D/1L, 50% wins)');
      expect(text).toContain('Plays like: Versatile all-rounder');
      expect(text).toContain('Italian Game (2 games, 100% wins)');
    } finally {
      await client.close();
      await handler.close();
      store.dispose();
    }
  });
});
