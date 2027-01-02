import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocket } from 'ws';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.js';
import type { AppOptions, OpeningsRoutes } from '../src/server/app.js';
import { attachWebSocket, closeWebSocketServer } from '../src/server/ws.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { AnalysisResponse } from '../src/shared/analysis.js';
import { DEFAULT_BOARD_THEME_ID } from '../src/shared/boardCatalog.js';
import type {
  CreateGameResponse,
  JoinGameResponse,
  ProfileResponse,
  PublicGame,
  PublicProfile,
  SwapSeatsResponse
} from '../src/shared/protocol.js';
import { GameStore } from '../src/store.js';

interface TestServer {
  base: string;
  wsUrl: string;
  close: () => Promise<void>;
}

async function startServer(options: AppOptions = {}): Promise<TestServer> {
  const profiles = new ProfileStore();
  const store = new GameStore({ profiles });
  const { app, mcpHandler } = createApp(store, { profiles, ...options });
  const server = createServer((req, res) => {
    app(req, res);
  });
  const wss = attachWebSocket(server, store);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
    close: async () => {
      await closeWebSocketServer(wss);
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

/** Extract the `name=value` pair from a single Set-Cookie response header. */
function sessionCookie(response: Response): string {
  const header = response.headers.get('set-cookie');
  if (!header) throw new Error('Expected a session cookie');
  const pair = header.split(';')[0];
  if (!pair?.startsWith('chess_mcp_session=')) throw new Error('Unexpected cookie');
  return pair;
}

async function postAs<T>(
  base: string,
  path: string,
  body: unknown,
  cookie?: string
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers,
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

/** A ready engine that streams one shallow step, then a deeper verdict. */
function fakeAnalysisEngine(): NonNullable<AppOptions['engine']> {
  return {
    status: () => ({
      phase: 'available',
      name: 'Fakefish',
      version: null,
      path: null,
      managed: false,
      depth: 14,
      download: null,
      error: null
    }),
    waitForEngine: () =>
      Promise.resolve({
        engineName: 'Fakefish',
        alive: true,
        analyze: (_fen, options) => {
          options.onUpdate?.({
            bestMoveUci: 'd2d4',
            lines: [
              {
                multipv: 1,
                cp: 12,
                mate: null,
                pv: ['d2d4', 'd7d5'],
                depth: 4,
                bound: false
              }
            ],
            depth: 4
          });
          return Promise.resolve({
            bestMoveUci: 'e2e4',
            lines: [
              { multipv: 1, cp: 31, mate: null, pv: ['e2e4', 'e7e5'], depth: 14, bound: false }
            ],
            depth: 14
          });
        },
        dispose: () => Promise.resolve()
      })
  };
}

describe('HTTP API and WebSocket', { tags: ['integration'] }, () => {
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

  it('signs up, signs in, and keeps a session cookie', async () => {
    const server = await startServer();
    try {
      const created = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse', name: 'Alice' })
      });
      expect(created.status).toBe(201);
      const createdBody = (await created.json()) as { profile: PublicProfile };
      expect(createdBody.profile.username).toBe('alice');
      expect(createdBody.profile.name).toBe('Alice');
      const cookie = sessionCookie(created);

      const session = await fetch(`${server.base}/api/auth/session`, {
        headers: { Cookie: cookie }
      });
      expect(session.status).toBe(200);
      expect(((await session.json()) as { profile: PublicProfile }).profile.id).toBe(
        createdBody.profile.id
      );

      const duplicate = await post<{ error: string }>(server.base, '/api/auth/signup', {
        username: 'ALICE',
        password: 'another password'
      });
      expect(duplicate.status).toBe(400);
      expect(duplicate.body.error).toMatch(/already taken/iu);

      const wrong = await post<{ error: string }>(server.base, '/api/auth/signin', {
        username: 'alice',
        password: 'wrong password'
      });
      expect(wrong.status).toBe(401);
      expect(wrong.body.error).toMatch(/invalid username or password/iu);

      const signedIn = await fetch(`${server.base}/api/auth/signin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse' })
      });
      expect(signedIn.status).toBe(200);
      const signInCookie = sessionCookie(signedIn);

      const signedOut = await fetch(`${server.base}/api/auth/signout`, {
        method: 'POST',
        headers: { Cookie: signInCookie }
      });
      expect(signedOut.status).toBe(200);

      const after = await fetch(`${server.base}/api/auth/session`, {
        headers: { Cookie: signInCookie }
      });
      expect(((await after.json()) as { profile: PublicProfile | null }).profile).toBeNull();
    } finally {
      await server.close();
    }
  });

  it('saves the signed-in account piece theme preference', async () => {
    const server = await startServer();
    try {
      const signup = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse', name: 'Alice' })
      });
      const cookie = sessionCookie(signup);

      const anonymous = await fetch(`${server.base}/api/preferences`);
      expect(anonymous.status).toBe(401);

      const initial = await fetch(`${server.base}/api/preferences`, {
        headers: { Cookie: cookie }
      });
      expect(initial.status).toBe(200);
      expect(await initial.json()).toEqual({
        pieceThemeId: null,
        boardThemeId: null,
        boardBackgroundId: null
      });

      const saved = await fetch(`${server.base}/api/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ pieceThemeId: 'kiwen-suwi' })
      });
      expect(saved.status).toBe(200);
      expect(await saved.json()).toEqual({
        pieceThemeId: 'kiwen-suwi',
        boardThemeId: null,
        boardBackgroundId: null
      });

      const reloaded = await fetch(`${server.base}/api/preferences`, {
        headers: { Cookie: cookie }
      });
      expect(await reloaded.json()).toEqual({
        pieceThemeId: 'kiwen-suwi',
        boardThemeId: null,
        boardBackgroundId: null
      });

      // The retired Default id migrates to Neo instead of being rejected.
      const migrated = await fetch(`${server.base}/api/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ pieceThemeId: 'default' })
      });
      expect(await migrated.json()).toMatchObject({ pieceThemeId: 'chesscom-neo' });
      const restored = await fetch(`${server.base}/api/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ pieceThemeId: 'kiwen-suwi' })
      });
      expect(restored.status).toBe(200);

      // Board choices are separate fields and update without touching the pieces.
      const board = await fetch(`${server.base}/api/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          boardThemeId: DEFAULT_BOARD_THEME_ID,
          boardBackgroundId: 'bg-d65et'
        })
      });
      expect(board.status).toBe(200);
      expect(await board.json()).toEqual({
        pieceThemeId: 'kiwen-suwi',
        boardThemeId: DEFAULT_BOARD_THEME_ID,
        boardBackgroundId: 'bg-d65et'
      });

      const rejected = await fetch(`${server.base}/api/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ boardThemeId: 'board-nope' })
      });
      expect(rejected.status).toBe(400);

      const unknown = await fetch(`${server.base}/api/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ pieceThemeId: 'not-a-theme' })
      });
      expect(unknown.status).toBe(400);
      expect(((await unknown.json()) as { error: string }).error).toMatch(/unknown piece theme/iu);

      // Clearing one field leaves the board choices alone.
      const cleared = await fetch(`${server.base}/api/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ pieceThemeId: null })
      });
      expect(await cleared.json()).toEqual({
        pieceThemeId: null,
        boardThemeId: DEFAULT_BOARD_THEME_ID,
        boardBackgroundId: 'bg-d65et'
      });
    } finally {
      await server.close();
    }
  });

  it('links games to the signed-in account', async () => {
    const server = await startServer();
    try {
      const signup = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse', name: 'Alice' })
      });
      const profile = ((await signup.json()) as { profile: PublicProfile }).profile;
      const cookie = sessionCookie(signup);

      const first = await postAs<CreateGameResponse>(
        server.base,
        '/api/games',
        { name: 'ignored', color: 'white' },
        cookie
      );
      expect(first.status).toBe(201);
      expect(first.body.game.seats.white).toEqual({
        kind: 'human',
        name: 'Alice',
        profileId: profile.id
      });

      const joined = await post<JoinGameResponse>(
        server.base,
        `/api/games/${first.body.game.id}/join`,
        { name: 'Bob', seat: 'black' }
      );
      expect(joined.status).toBe(200);

      // The session cookie is accepted in place of a seat token.
      const played = await postAs<{ game: PublicGame }>(
        server.base,
        `/api/games/${first.body.game.id}/moves`,
        { move: 'e4' },
        cookie
      );
      expect(played.status).toBe(200);

      const second = await postAs<CreateGameResponse>(
        server.base,
        '/api/games',
        { name: 'ignored', color: 'black' },
        cookie
      );
      const secondJoin = await post<JoinGameResponse>(
        server.base,
        `/api/games/${second.body.game.id}/join`,
        { name: 'Bob', seat: 'white' }
      );
      await post(server.base, `/api/games/${second.body.game.id}/moves`, {
        move: 'd4',
        token: secondJoin.body.token
      });
      const secondMove = await postAs<{ game: PublicGame }>(
        server.base,
        `/api/games/${second.body.game.id}/moves`,
        { move: 'd5' },
        cookie
      );
      expect(secondMove.status).toBe(200);

      const profileResponse = await fetch(`${server.base}/api/profiles/${profile.id}`);
      expect(profileResponse.status).toBe(200);
      const profileBody = (await profileResponse.json()) as ProfileResponse;
      expect(profileBody.profile.name).toBe('Alice');
      expect(profileBody.games.map((game) => game.id).toSorted()).toEqual(
        [first.body.game.id, second.body.game.id].toSorted()
      );

      const renamed = await fetch(`${server.base}/api/profiles/${profile.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ name: 'Alice B' })
      });
      expect(renamed.status).toBe(200);
      expect(((await renamed.json()) as { profile: PublicProfile }).profile.name).toBe('Alice B');

      // The avatar can be updated without touching the display name.
      const withImage = await fetch(`${server.base}/api/profiles/${profile.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ imageUrl: 'https://example.com/alice.png' })
      });
      expect(withImage.status).toBe(200);
      const imageProfile = ((await withImage.json()) as { profile: PublicProfile }).profile;
      expect(imageProfile.imageUrl).toBe('https://example.com/alice.png');
      expect(imageProfile.name).toBe('Alice B');

      const badImage = await fetch(`${server.base}/api/profiles/${profile.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ imageUrl: 'javascript:alert(1)' })
      });
      expect(badImage.status).toBe(400);

      const named = await postAs<CreateGameResponse>(
        server.base,
        '/api/games',
        { name: 'ignored', color: 'white' },
        cookie
      );
      expect(named.body.game.seats.white.name).toBe('Alice B');

      const anonymousRename = await fetch(`${server.base}/api/profiles/${profile.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Mallory' })
      });
      expect(anonymousRename.status).toBe(401);

      const guest = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Guest',
        color: 'white'
      });
      expect(guest.body.game.seats.white).toEqual({ kind: 'human', name: 'Guest' });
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

      const badMove = await post<{ error: string }>(server.base, `/api/games/${gameId}/moves`, {
        move: 'd4',
        token: joined.body.token
      });
      expect(badMove.status).toBe(400);
      expect(badMove.body.error).toMatch(/white's turn/iu);

      const missingToken = await post<{ error: string }>(
        server.base,
        `/api/games/${gameId}/moves`,
        { move: 'e4' }
      );
      expect(missingToken.status).toBe(400);
      expect(missingToken.body.error).toMatch(/seat token/iu);

      const played = await post<{ game: PublicGame }>(server.base, `/api/games/${gameId}/moves`, {
        move: 'e4',
        token: created.body.token,
        note: 'Centre control'
      });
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

      const played = await post<{ game: PublicGame }>(server.base, `/api/games/${gameId}/moves`, {
        move: 'e4',
        token: created.body.token,
        note: 'Watch the d5 break'
      });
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

  it('answers a liveness ping with pong on the same socket', async () => {
    const server = await startServer();
    try {
      const socket = await openSocket(server.wsUrl);
      try {
        const pong = nextMessage(socket, (message) => message.type === 'pong');
        socket.send(JSON.stringify({ type: 'ping' }));
        expect((await pong).type).toBe('pong');
      } finally {
        socket.close();
      }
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
      expect(invalid.body.error).toMatch(/unknown time control/iu);
    } finally {
      await server.close();
    }
  });

  it('creates a bot-vs-bot game with no seat to claim', async () => {
    const server = await startServer({ bots: { installed: () => true } });
    try {
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Spectator',
        color: 'none',
        bots: [
          { presetId: 'maia3', rating: 1200, seat: 'white', seed: 7 },
          { presetId: '4ku', seat: 'black', seed: 9 }
        ]
      });

      expect(created.status).toBe(201);
      // Nobody holds a seat, so the creator only watches: no token is issued.
      expect(created.body.seat).toBeNull();
      expect(created.body.token).toBeNull();
      expect(created.body.game.seats.white).toEqual({
        kind: 'bot',
        name: 'Maia-3 1200',
        bot: { presetId: 'maia3', rating: 1200 }
      });
      expect(created.body.game.seats.black).toEqual({
        kind: 'bot',
        name: '4ku 5.1',
        bot: { presetId: '4ku', rating: 0 }
      });
      expect(created.body.game.status.phase).toBe('playing');
      expect(created.body.game.turn).toBe('white');
    } finally {
      await server.close();
    }
  });

  it('records an agent creator seat and seats a bot opposite it', async () => {
    const server = await startServer({ bots: { installed: () => true } });
    try {
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Cline',
        color: 'white',
        kind: 'llm',
        bot: { presetId: 'maia3', rating: 1700 }
      });

      expect(created.status).toBe(201);
      expect(created.body.seat).toBe('white');
      expect(created.body.game.seats.white).toEqual({ kind: 'llm', name: 'Cline' });
      expect(created.body.game.seats.black).toEqual({
        kind: 'bot',
        name: 'Maia-3 1700',
        bot: { presetId: 'maia3', rating: 1700 }
      });

      // A creator seat is a person or an agent; "bot" is not a creator kind.
      const badKind = await post<{ error: string }>(server.base, '/api/games', {
        name: 'Cline',
        color: 'white',
        kind: 'bot'
      });
      expect(badKind.status).toBe(400);
    } finally {
      await server.close();
    }
  });

  it('seats a bot opposite the seat an agent joins later', async () => {
    const server = await startServer({ bots: { installed: () => true } });
    try {
      // The LLM-vs-bot preset: the creator spectates, one seat is an engine and
      // the other stays open for the agent.
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Spectator',
        color: 'none',
        bots: [{ presetId: 'maia3', rating: 1700, seat: 'black' }]
      });

      expect(created.status).toBe(201);
      expect(created.body.seat).toBeNull();
      expect(created.body.game.seats.white).toEqual({ kind: 'open', name: 'Open' });
      expect(created.body.game.seats.black.kind).toBe('bot');

      const joined = await post<JoinGameResponse>(
        server.base,
        `/api/games/${created.body.game.id}/join`,
        { name: 'Cline', seat: 'white', kind: 'llm' }
      );

      expect(joined.status).toBe(200);
      expect(joined.body.game.seats.white).toEqual({ kind: 'llm', name: 'Cline' });
      expect(joined.body.game.turn).toBe('white');
    } finally {
      await server.close();
    }
  });

  it('rejects bot-vs-bot requests that claim a human side or repeat a seat', async () => {
    const server = await startServer({ bots: { installed: () => true } });
    try {
      const humanSide = await post<{ error: string }>(server.base, '/api/games', {
        name: 'Spectator',
        color: 'white',
        bots: [
          { presetId: 'maia3', seat: 'white' },
          { presetId: 'maia3', seat: 'black' }
        ]
      });
      expect(humanSide.status).toBe(400);
      expect(humanSide.body.error).toMatch(/color "none"/iu);

      const repeated = await post<{ error: string }>(server.base, '/api/games', {
        name: 'Spectator',
        color: 'none',
        bots: [
          { presetId: 'maia3', seat: 'white' },
          { presetId: 'maia3', seat: 'white' }
        ]
      });
      expect(repeated.status).toBe(400);
      expect(repeated.body.error).toMatch(/different seat/iu);

      const missingSeat = await post<{ error: string }>(server.base, '/api/games', {
        name: 'Spectator',
        color: 'none',
        bots: [{ presetId: 'maia3' }]
      });
      expect(missingSeat.status).toBe(400);
      expect(missingSeat.body.error).toMatch(/needs a seat/iu);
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
      const played = await post<{ game: PublicGame }>(server.base, `/api/games/${gameId}/moves`, {
        move: 'd4',
        token: joined.body.token
      });
      expect(played.status).toBe(200);
      expect(played.body.game.moves[0]?.san).toBe('d4');

      const afterMove = await post<{ error: string }>(
        server.base,
        `/api/games/${gameId}/swap-seats`,
        { token: created.body.token }
      );
      expect(afterMove.status).toBe(400);
      expect(afterMove.body.error).toMatch(/before the first move/iu);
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

      const start = await post<{ error: string }>(server.base, `/api/games/${gameId}/review`, {});
      expect(start.status).toBe(503);
      expect(start.body.error).toMatch(/not enabled/iu);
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

    const text =
      '# chess-mcp openings v1\nrnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -\tB00\tTest\n';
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

  it('serves a profile summary without the game list for player cards', async () => {
    const server = await startServer();
    try {
      const created = await fetch(`${server.base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse', name: 'Alice' })
      });
      const { profile } = (await created.json()) as { profile: PublicProfile };

      const response = await fetch(`${server.base}/api/profiles/${profile.id}/summary`);
      expect(response.status).toBe(200);
      const summary = (await response.json()) as { profile: PublicProfile; games?: unknown };
      expect(summary.profile.id).toBe(profile.id);
      expect(summary.profile.username).toBe('alice');
      expect(summary.games).toBeUndefined();
    } finally {
      await server.close();
    }
  });
});

describe('custom starting positions API', { tags: ['integration'] }, () => {
  it('creates a game from a custom starting FEN and validates it', async () => {
    const server = await startServer();
    try {
      const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white',
        fen
      });
      expect(created.status).toBe(201);
      expect(created.body.game.initialFen).toBe(fen);
      expect(created.body.game.fen).toBe(fen);
      expect(created.body.game.legalMoves).toContain('e4');

      const badFen = await post<{ error: string }>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white',
        fen: 'not-a-fen'
      });
      expect(badFen.status).toBe(400);
      expect(badFen.body.error).toMatch(/valid FEN/iu);

      const finished = await post<{ error: string }>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white',
        fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'
      });
      expect(finished.status).toBe(400);
      expect(finished.body.error).toMatch(/already over/iu);
    } finally {
      await server.close();
    }
  });
});

describe('analysis board API', { tags: ['integration'] }, () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  it('analyses a position for the analysis board and degrades without an engine', async () => {
    const bare = await startServer();
    try {
      const denied = await post<{ error: string }>(bare.base, '/api/analysis', { fen: START });
      expect(denied.status).toBe(503);
      expect(denied.body.error).toMatch(/not enabled/iu);
    } finally {
      await bare.close();
    }

    const server = await startServer({ engine: fakeAnalysisEngine() });
    try {
      // The response is NDJSON: one snapshot per depth step, deepest last.
      const response = await fetch(`${server.base}/api/analysis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen: START })
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('application/x-ndjson');
      const snapshots = (await response.text())
        .trim()
        .split('\n')
        .map((line) => (JSON.parse(line) as AnalysisResponse).analysis);
      expect(snapshots).toHaveLength(2);
      expect(snapshots[0]).toMatchObject({ depth: 4, lines: [{ cp: 12 }] });
      expect(snapshots[1]).toMatchObject({
        turn: 'white',
        engineName: 'Fakefish',
        depth: 14,
        finished: null,
        lines: [{ multipv: 1, cp: 31, pv: ['e2e4', 'e7e5'] }]
      });

      const invalid = await post<{ error: string }>(server.base, '/api/analysis', { fen: 'nope' });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toMatch(/valid FEN/iu);

      const missing = await post<{ error: string }>(server.base, '/api/analysis', {});
      expect(missing.status).toBe(400);
    } finally {
      await server.close();
    }
  });
});
