import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.js';
import type { AppOptions, PuzzleRoutes } from '../src/server/app.js';
import type {
  PuzzleAttemptResult,
  PuzzleQuery,
  PuzzleStatus,
  PuzzleView
} from '../src/shared/puzzles.js';
import { GameStore } from '../src/store.js';

interface TestServer {
  base: string;
  close: () => Promise<void>;
}

async function startServer(options: AppOptions = {}): Promise<TestServer> {
  const store = new GameStore({});
  const { app, mcpHandler } = createApp(store, options);
  const server = createServer((req, res) => {
    app(req, res);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  };
}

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

const PUZZLE: PuzzleView = {
  id: 'p1',
  fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
  solverColor: 'white',
  rating: 800,
  themes: ['mateIn1', 'backRankMate'],
  openingTags: [],
  gameUrl: null,
  lastMove: { from: 'e8', to: 'd7' },
  source: 'lichess'
};

const READY: PuzzleStatus = {
  phase: 'ready',
  count: 1,
  source: {
    name: 'Test puzzles',
    license: 'CC0-1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sourceUrl: 'https://example.com'
  },
  error: null,
  progress: null
};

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
      rating: null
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

      const solved = await post<PuzzleAttemptResult>(
        server.base,
        '/api/puzzles/p1/attempt',
        { move: 'a1a8', step: 0 }
      );
      expect(solved.status).toBe(200);
      expect(solved.body.correct).toBe(true);
      expect(solved.body.solved).toBe(true);

      const invalid = await post<{ error: string }>(
        server.base,
        '/api/puzzles/p1/attempt',
        { move: 'not-a-move', step: 0 }
      );
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toContain('Invalid request');

      const install = await fetch(`${server.base}/api/puzzles/install`, { method: 'POST' });
      expect(install.status).toBe(202);
      expect(fake.retries()).toBe(1);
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
