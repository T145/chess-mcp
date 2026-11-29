import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocket } from 'ws';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.js';
import type { AppOptions, OpeningsRoutes } from '../src/server/app.js';
import { attachWebSocket, closeWebSocketServer } from '../src/server/ws.js';
import type {
  CreateGameResponse,
  JoinGameResponse,
  PublicGame,
  SwapSeatsResponse
} from '../src/shared/protocol.js';
import { GameStore } from '../src/store.js';

interface TestServer {
  base: string;
  wsUrl: string;
  close: () => Promise<void>;
}

async function startServer(options: AppOptions = {}): Promise<TestServer> {
  const store = new GameStore();
  const { app, mcpHandler } = createApp(store, options);
  const server = createServer((req, res) => { app(req, res); });
  const wss = attachWebSocket(server, store);

  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
    close: async () => {
      await closeWebSocketServer(wss);
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
    }
  };
}

async function post<T>(base: string, path: string, body: unknown): Promise<{ status: number; body: T }> {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: (await response.json()) as T };
}

function nextMessage(
  socket: Readonly<WebSocket>,
  predicate: (message: Readonly<Record<string, unknown>>) => boolean,
  timeoutMs = 4_000
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off('message', onMessage);
      socket.off('close', onClose);
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);

    const onMessage = (data: unknown): void => {
      try {
        const message = JSON.parse(String(data)) as Record<string, unknown>;
        if (predicate(message)) {
          cleanup();
          resolve(message);
        }
      } catch {
        // Ignore non-JSON frames.
      }
    };

    const onClose = (): void => {
      cleanup();
      reject(new Error('WebSocket closed'));
    };

    socket.on('message', onMessage);
    socket.on('close', onClose);
  });
}

async function openSocket(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  const snapshot = nextMessage(socket, (message) => message.type === 'snapshot');
  await once(socket, 'open');
  await snapshot;
  return socket;
}

describe('HTTP API and WebSocket', () => {
  it('reports health', async () => {
    const server = await startServer();
    try {
      const response = await fetch(`${server.base}/api/health`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, games: 0 });
    } finally {
      await server.close();
    }
  });

  it('creates a game, joins the other seat, and validates moves', async () => {
    const server = await startServer();
    try {
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white'
      });
      expect(created.status).toBe(201);
      expect(created.body.seat).toBe('white');
      expect(created.body.token).toBeTruthy();

      const gameId = created.body.game.id;
      const joined = await post<JoinGameResponse>(server.base, `/api/games/${gameId}/join`, {
        name: 'Bob',
        seat: 'black'
      });
      expect(joined.status).toBe(200);
      expect(joined.body.seat).toBe('black');
      expect(joined.body.game.seats.black).toEqual({ kind: 'human', name: 'Bob' });

      const badMove = await post<{ error: string }>(
        server.base,
        `/api/games/${gameId}/moves`,
        { move: 'd4', token: joined.body.token }
      );
      expect(badMove.status).toBe(400);
      expect(badMove.body.error).toMatch(/white's turn/ui);

      const missingToken = await post<{ error: string }>(
        server.base,
        `/api/games/${gameId}/moves`,
        { move: 'e4' }
      );
      expect(missingToken.status).toBe(400);
      expect(missingToken.body.error).toMatch(/seat token/ui);

      const played = await post<{ game: PublicGame }>(
        server.base,
        `/api/games/${gameId}/moves`,
        { move: 'e4', token: created.body.token, note: 'Centre control' }
      );
      expect(played.status).toBe(200);
      expect(played.body.game.moves[0]?.san).toBe('e4');
      expect(played.body.game.turn).toBe('black');

      // The reasoning is withheld from the web API while the game is running.
      expect(played.body.game.moves[0]?.note).toBeUndefined();
      expect(played.body.game.pgn).not.toContain('Centre control');

      const live = await fetch(`${server.base}/api/games/${gameId}`);
      const liveGame = (await (live.json() as Promise<{ game: PublicGame }>)).game;
      expect(liveGame.moves[0]?.note).toBeUndefined();
      expect(liveGame.pgn).not.toContain('Centre control');

      // Once the game ends the notes become public, in the PGN too.
      const resigned = await post<{ game: PublicGame }>(
        server.base,
        `/api/games/${gameId}/resign`,
        { token: joined.body.token }
      );
      expect(resigned.status).toBe(200);
      expect(resigned.body.game.moves[0]?.note).toBe('Centre control');
      expect(resigned.body.game.pgn).toContain('1. e4 {Centre control}');
    } finally {
      await server.close();
    }
  });

  it('broadcasts game updates to WebSocket clients', async () => {
    const server = await startServer();
    try {
      const socket = await openSocket(server.wsUrl);
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white'
      });
      const gameId = created.body.game.id;

      const update = nextMessage(
        socket,
        (message) => message.type === 'game' && (message.game as PublicGame).id === gameId
      );

      const played = await post<{ game: PublicGame }>(
        server.base,
        `/api/games/${gameId}/moves`,
        { move: 'e4', token: created.body.token, note: 'Watch the d5 break' }
      );
      expect(played.status).toBe(200);

      const message = await update;
      const broadcast = message.game as PublicGame;
      expect(broadcast.moves[0]?.san).toBe('e4');
      expect(broadcast.moves[0]?.note).toBeUndefined();
      expect(broadcast.pgn).not.toContain('Watch the d5 break');
      socket.close();
    } finally {
      await server.close();
    }
  });

  it('creates games with a clock preset and rejects unknown ones', async () => {
    const server = await startServer();
    try {
      const timed = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white',
        timeControl: '3+2'
      });
      expect(timed.status).toBe(201);
      expect(timed.body.game.clock).toMatchObject({
        category: 'blitz',
        label: '3 + 2',
        baseMs: 180_000,
        incrementMs: 2_000,
        whiteMs: 180_000,
        blackMs: 180_000
      });

      const untimed = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Bob',
        color: 'black'
      });
      expect(untimed.body.game.clock).toBeNull();

      const invalid = await post<{ error: string }>(server.base, '/api/games', {
        name: 'Eve',
        color: 'white',
        timeControl: '99+1'
      });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toMatch(/unknown time control/ui);
    } finally {
      await server.close();
    }
  });

  it('swaps seats before the first move and reports the new seat', async () => {
    const server = await startServer();
    try {
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white'
      });
      const gameId = created.body.game.id;
      const joined = await post<JoinGameResponse>(server.base, `/api/games/${gameId}/join`, {
        name: 'Bob',
        seat: 'black'
      });

      const swapped = await post<SwapSeatsResponse>(
        server.base,
        `/api/games/${gameId}/swap-seats`,
        { token: joined.body.token }
      );

      expect(swapped.status).toBe(200);
      expect(swapped.body.seat).toBe('white');
      expect(swapped.body.game.seats.white.name).toBe('Bob');
      expect(swapped.body.game.seats.black.name).toBe('Alice');

      // Bob's existing token now controls White.
      const played = await post<{ game: PublicGame }>(
        server.base,
        `/api/games/${gameId}/moves`,
        { move: 'd4', token: joined.body.token }
      );
      expect(played.status).toBe(200);
      expect(played.body.game.moves[0]?.san).toBe('d4');

      const afterMove = await post<{ error: string }>(
        server.base,
        `/api/games/${gameId}/swap-seats`,
        { token: created.body.token }
      );
      expect(afterMove.status).toBe(400);
      expect(afterMove.body.error).toMatch(/before the first move/ui);
    } finally {
      await server.close();
    }
  });

  it('reports JSON 400 for invalid request bodies and 404 for unknown routes', async () => {
    const server = await startServer();
    try {
      const invalid = await post<{ error: string }>(server.base, '/api/games', { name: '' });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toContain('Invalid request');

      const missing = await fetch(`${server.base}/api/nope`);
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: 'Not found' });
    } finally {
      await server.close();
    }
  });

  it('exposes engine/review routes and degrades without an engine', async () => {
    const server = await startServer();
    try {
      const engine = await fetch(`${server.base}/api/engine`);
      expect(engine.status).toBe(200);
      const engineBody = (await engine.json()) as { engine: { phase: string } };
      expect(engineBody.engine.phase).toBe('unavailable');

      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white'
      });
      const gameId = created.body.game.id;
      const joined = await post<JoinGameResponse>(server.base, `/api/games/${gameId}/join`, {
        name: 'Bob',
        seat: 'black'
      });
      await post(server.base, `/api/games/${gameId}/moves`, {
        move: 'e4',
        token: created.body.token
      });
      await post(server.base, `/api/games/${gameId}/resign`, {
        token: joined.body.token
      });

      const state = await fetch(`${server.base}/api/games/${gameId}/review`);
      expect(state.status).toBe(200);
      const stateBody = (await state.json()) as { review: { phase: string; gameId: string } };
      expect(stateBody.review.gameId).toBe(gameId);
      expect(stateBody.review.phase).toBe('failed');

      const start = await post<{ error: string }>(
        server.base,
        `/api/games/${gameId}/review`,
        {}
      );
      expect(start.status).toBe(503);
      expect(start.body.error).toMatch(/not enabled/ui);
    } finally {
      await server.close();
    }
  });

  it('serves the opening book with an ETag and 503 until it is ready', async () => {
    const notReady = await startServer();
    try {
      const response = await fetch(`${notReady.base}/api/openings/book`);
      expect(response.status).toBe(503);
      const catalog = await fetch(`${notReady.base}/api/openings/catalog`);
      expect(catalog.status).toBe(503);
      const status = await fetch(`${notReady.base}/api/openings`);
      const statusBody = (await status.json()) as { openings: { phase: string } };
      expect(statusBody.openings.phase).toBe('disabled');
    } finally {
      await notReady.close();
    }

    const text = '# chess-mcp openings v1\nrnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -\tB00\tTest\n';
    const catalogText = '# chess-mcp opening-catalog v1\nB00\tTest Opening\te4 e5 Nf3\n';
    let retries = 0;
    const openings: OpeningsRoutes = {
      statusInfo: () => ({
        phase: 'ready',
        positions: 1,
        source: null,
        error: null
      }),
      bookText: () => text,
      etag: () => '"deadbeef"',
      catalogText: () => catalogText,
      catalogEtag: () => '"cafebabe"',
      retry: () => {
        retries += 1;
      }
    };

    const server = await startServer({ openings });
    try {
      const response = await fetch(`${server.base}/api/openings/book`);
      expect(response.status).toBe(200);
      expect(response.headers.get('etag')).toBe('"deadbeef"');
      expect(response.headers.get('content-type')).toContain('text/plain');
      expect(await response.text()).toBe(text);

      const cached = await fetch(`${server.base}/api/openings/book`, {
        headers: { 'If-None-Match': '"deadbeef"' }
      });
      expect(cached.status).toBe(304);

      const catalog = await fetch(`${server.base}/api/openings/catalog`);
      expect(catalog.status).toBe(200);
      expect(catalog.headers.get('etag')).toBe('"cafebabe"');
      expect(await catalog.text()).toBe(catalogText);

      const cachedCatalog = await fetch(`${server.base}/api/openings/catalog`, {
        headers: { 'If-None-Match': '"cafebabe"' }
      });
      expect(cachedCatalog.status).toBe(304);

      const install = await fetch(`${server.base}/api/openings/install`, { method: 'POST' });
      expect(install.status).toBe(202);
      expect(retries).toBe(1);
    } finally {
      await server.close();
    }
  });
});
