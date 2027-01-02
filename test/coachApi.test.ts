import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { WebSocket } from 'ws';
import { describe, expect, it } from 'vitest';

import { CoachService } from '../src/coach/service.js';
import { createMcpServer } from '../src/mcp.js';
import { ProfileStore } from '../src/profiles/store.js';
import { createApp } from '../src/server/app.js';
import { attachWebSocket, closeWebSocketServer } from '../src/server/ws.js';
import type { CoachResponse } from '../src/shared/coach.js';
import type { CreateGameResponse, SignupResponse } from '../src/shared/protocol.js';
import { GameStore } from '../src/store.js';
import { sessionCookie, startServer } from './appServer.js';
import { textOf } from './mcpResult.js';

async function post<T>(
  base: string,
  path: string,
  body: unknown,
  headers: Readonly<Record<string, string>> = {}
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: (await response.json()) as T };
}

async function send(
  base: string,
  path: string,
  body: unknown,
  method: 'DELETE' | 'POST' = 'POST',
  headers: Readonly<Record<string, string>> = {}
): Promise<{ status: number; body: CoachResponse & { error?: string } }> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });
  return {
    status: response.status,
    body: (await response.json()) as CoachResponse & { error?: string }
  };
}

async function getCoach(base: string, gameId: string, token?: string): Promise<CoachResponse> {
  const query = token ? `?${new URLSearchParams({ token }).toString()}` : '';
  const response = await fetch(`${base}/api/games/${gameId}/coach${query}`);
  expect(response.status).toBe(200);
  return (await response.json()) as CoachResponse;
}

function gameIdFrom(text: string): string {
  const id = /Created game ([a-f0-9]{8})/u.exec(text)?.[1];
  if (!id) throw new Error(`No game id in: ${text}`);
  return id;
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

function mcpHarness() {
  const store = new GameStore();
  const coach = new CoachService({ store });
  const handler = createMcpHandler(() =>
    createMcpServer(store, null, null, null, null, null, coach)
  );
  const clients: Client[] = [];
  const connect = async (): Promise<Client> => {
    const transport = new StreamableHTTPClientTransport(new URL('http://test.local/mcp'), {
      fetch: (url, init) => handler.fetch(new Request(url, init))
    });
    const client = new Client(
      { name: 'vitest', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(transport);
    clients.push(client);
    return client;
  };
  const close = async (): Promise<void> => {
    await Promise.all(clients.map((client) => client.close()));
    await handler.close();
    coach.dispose();
    store.dispose();
  };
  return { store, coach, connect, close };
}

describe('coach REST API', { tags: ['integration'] }, () => {
  it('attaches a coach, takes player chat, and removes it with seat auth', async () => {
    const server = await startServer();
    try {
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white'
      });
      const gameId = created.body.game.id;
      const token = created.body.token ?? '';
      const joined = await post<{ token: string }>(server.base, `/api/games/${gameId}/join`, {
        name: 'Bob',
        seat: 'black'
      });
      const blackToken = joined.body.token;

      const unauthenticated = await fetch(`${server.base}/api/games/${gameId}/coach`);
      expect(unauthenticated.status).toBe(401);
      expect((await getCoach(server.base, gameId, token)).coach).toBeNull();

      const denied = await send(server.base, `/api/games/${gameId}/coach`, {
        personalityId: 'club-coach'
      });
      expect(denied.status).toBe(401);
      expect(denied.body.error).toMatch(/sign in as a player/iu);

      const wrongToken = await send(server.base, `/api/games/${gameId}/coach`, {
        personalityId: 'club-coach',
        token: 'not-a-token'
      });
      expect(wrongToken.status).toBe(400);
      expect(wrongToken.body.error).toMatch(/invalid seat token/iu);

      const unknown = await send(server.base, `/api/games/${gameId}/coach`, {
        personalityId: 'nobody',
        token
      });
      expect(unknown.status).toBe(400);
      expect(unknown.body.error).toMatch(/Unknown coach personality/u);

      const attached = await send(server.base, `/api/games/${gameId}/coach`, {
        personalityId: 'tactics-coach',
        token
      });
      expect(attached.status).toBe(200);
      expect(attached.body.coach?.config.name).toBe('Tactics Tony');
      expect(attached.body.coach?.messages).toEqual([]);

      const chatted = await send(server.base, `/api/games/${gameId}/coach/messages`, {
        text: '  How should I play this position?  ',
        token: blackToken
      });
      expect(chatted.status).toBe(200);
      expect(chatted.body.coach?.messages).toHaveLength(1);
      expect(chatted.body.coach?.messages[0]).toMatchObject({
        role: 'player',
        text: 'How should I play this position?',
        ply: 0
      });

      const empty = await send(server.base, `/api/games/${gameId}/coach/messages`, {
        text: '   ',
        token
      });
      expect(empty.status).toBe(400);

      const removed = await send(server.base, `/api/games/${gameId}/coach`, { token }, 'DELETE');
      expect(removed.status).toBe(200);
      expect(removed.body.coach).toBeNull();
      expect((await getCoach(server.base, gameId, token)).coach).toBeNull();
      expect((await send(server.base, '/api/games/deadbeef/coach', { token })).status).toBe(400);
    } finally {
      await server.close();
    }
  });

  it('lets hotseat games attach a coach and chat without tokens', async () => {
    const server = await startServer();
    try {
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Host',
        color: 'none'
      });
      const gameId = created.body.game.id;

      const attached = await send(server.base, `/api/games/${gameId}/coach`, {
        name: 'Custom Coach',
        avatar: '♞',
        systemPrompt: 'Give one concrete idea per move.'
      });
      expect(attached.status).toBe(200);
      expect(attached.body.coach?.config).toMatchObject({
        personalityId: null,
        name: 'Custom Coach',
        avatar: '♞',
        tagline: 'Custom coach',
        systemPrompt: 'Give one concrete idea per move.'
      });

      const chatted = await send(server.base, `/api/games/${gameId}/coach/messages`, {
        text: 'Ready when you are.'
      });
      expect(chatted.status).toBe(200);
      expect(chatted.body.coach?.messages[0]?.text).toBe('Ready when you are.');
    } finally {
      await server.close();
    }
  });
});

describe('coach WebSocket and account auth', { tags: ['integration'] }, () => {
  it('broadcasts coach state and accepts the signed-in account cookie', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles });
    const coach = new CoachService({ store });
    const { app, mcpHandler } = createApp(store, { profiles, coach });
    const server = createServer((req, res) => {
      app(req, res);
    });
    const wss = attachWebSocket(server, store, { coach });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    const socket = await openSocket(`ws://127.0.0.1:${port}/ws`);
    try {
      const signupResponse = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'correct horse', name: 'Alice' })
      });
      expect(signupResponse.status).toBe(201);
      const cookie = sessionCookie(signupResponse);
      const profile = ((await signupResponse.json()) as SignupResponse).profile;

      const created = await post<CreateGameResponse>(
        base,
        '/api/games',
        { name: 'ignored', color: 'white' },
        { Cookie: cookie }
      );
      expect(created.body.game.seats.white.profileId).toBe(profile.id);
      const gameId = created.body.game.id;

      const attachedEvent = nextMessage(
        socket,
        (message) => message.type === 'coach' && message.id === gameId && message.coach !== null
      );
      const attached = await send(
        base,
        `/api/games/${gameId}/coach`,
        { personalityId: 'openings-coach' },
        'POST',
        { Cookie: cookie }
      );
      expect(attached.status).toBe(200);
      expect(attached.body.coach?.config.name).toBe('Opening Olga');
      const broadcast = await attachedEvent;
      expect((broadcast.coach as { config: { name: string } }).config.name).toBe('Opening Olga');

      const messageEvent = nextMessage(
        socket,
        (message) =>
          message.type === 'coach' &&
          message.id === gameId &&
          Array.isArray((message.coach as { messages?: unknown[] }).messages) &&
          (message.coach as { messages: unknown[] }).messages.length === 1
      );
      const chatted = await send(
        base,
        `/api/games/${gameId}/coach/messages`,
        { text: 'Which opening is this?' },
        'POST',
        { Cookie: cookie }
      );
      expect(chatted.status).toBe(200);
      const update = await messageEvent;
      expect(
        (update.coach as { messages: Array<{ role: string; text: string }> }).messages[0]
      ).toMatchObject({ role: 'player', text: 'Which opening is this?' });

      const detachEvent = nextMessage(
        socket,
        (message) => message.type === 'coach' && message.id === gameId && message.coach === null
      );
      const detached = await send(base, `/api/games/${gameId}/coach`, {}, 'DELETE', {
        Cookie: cookie
      });
      expect(detached.status).toBe(200);
      expect(await detachEvent).toMatchObject({ type: 'coach', id: gameId, coach: null });
    } finally {
      socket.close();
      await closeWebSocketServer(wss);
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
      coach.dispose();
      store.dispose();
    }
  });
});

describe('coach MCP tools', { tags: ['integration'] }, () => {
  it('attaches presets and custom coaches and returns the brief', async () => {
    const harness = mcpHarness();
    try {
      const client = await harness.connect();
      const created = await client.callTool({
        name: 'create_game',
        arguments: { as: 'none', name: 'Hotseat' }
      });
      const gameId = gameIdFrom(textOf(created));

      const attached = await client.callTool({
        name: 'coach_game',
        arguments: { game_id: gameId, personality: 'tactics-coach' }
      });
      const brief = textOf(attached);
      expect(attached.isError).toBeFalsy();
      expect(brief).toContain('Coach attached.');
      expect(brief).toContain('Tactics Tony');
      expect(brief).toContain('System prompt (follow it with every reply):');
      expect(brief).toContain('checks, captures, and threats');
      expect(brief).toContain(`Game ${gameId}`);
      expect(brief).toContain('Chat transcript: no messages yet.');

      const again = await client.callTool({
        name: 'coach_game',
        arguments: { game_id: gameId }
      });
      expect(textOf(again)).toContain('A coach is already attached.');
      expect(harness.coach.state(gameId)?.config.name).toBe('Tactics Tony');

      const updated = await client.callTool({
        name: 'coach_game',
        arguments: { game_id: gameId, name: 'Coach Max' }
      });
      expect(textOf(updated)).toContain('Coach updated.');
      expect(harness.coach.state(gameId)?.config).toMatchObject({
        personalityId: 'tactics-coach',
        name: 'Coach Max'
      });

      const second = await client.callTool({
        name: 'create_game',
        arguments: { as: 'none', name: 'Second' }
      });
      const secondId = gameIdFrom(textOf(second));
      const custom = await client.callTool({
        name: 'coach_game',
        arguments: {
          game_id: secondId,
          name: 'Coach Max',
          avatar: '♞',
          system_prompt: 'Name one idea per move.'
        }
      });
      expect(textOf(custom)).toContain('Coach Max');
      expect(harness.coach.state(secondId)?.config).toMatchObject({
        personalityId: null,
        avatar: '♞',
        systemPrompt: 'Name one idea per move.'
      });

      const third = await client.callTool({
        name: 'create_game',
        arguments: { as: 'none', name: 'Third' }
      });
      const thirdId = gameIdFrom(textOf(third));
      const invalid = await client.callTool({
        name: 'coach_game',
        arguments: { game_id: thirdId, personality: 'nobody' }
      });
      expect(invalid.isError).toBe(true);
      expect(textOf(invalid)).toMatch(/Unknown coach personality/u);

      const incomplete = await client.callTool({
        name: 'coach_game',
        arguments: { game_id: thirdId, name: 'No Prompt' }
      });
      expect(incomplete.isError).toBe(true);
      expect(textOf(incomplete)).toMatch(/custom coach both a name and a systemPrompt/u);

      const defaultPreset = await client.callTool({
        name: 'coach_game',
        arguments: { game_id: thirdId }
      });
      expect(textOf(defaultPreset)).toContain('Coach Sam');
    } finally {
      await harness.close();
    }
  });

  it('posts coaching replies and waits for player messages and moves', async () => {
    const harness = mcpHarness();
    try {
      const client = await harness.connect();
      const created = await client.callTool({
        name: 'create_game',
        arguments: { as: 'none', name: 'Hotseat' }
      });
      const gameId = gameIdFrom(textOf(created));

      const early = await client.callTool({
        name: 'coach_say',
        arguments: { game_id: gameId, message: 'Hello' }
      });
      expect(early.isError).toBe(true);
      expect(textOf(early)).toMatch(/No coach is attached/u);

      await client.callTool({
        name: 'coach_game',
        arguments: { game_id: gameId, personality: 'club-coach' }
      });

      const invalidPly = await client.callTool({
        name: 'coach_say',
        arguments: { game_id: gameId, message: 'Too far', ply: 5 }
      });
      expect(invalidPly.isError).toBe(true);
      expect(textOf(invalidPly)).toMatch(/between 0 and 0/u);

      const said = await client.callTool({
        name: 'coach_say',
        arguments: { game_id: gameId, message: 'Develop your pieces.', ply: 0 }
      });
      const saidText = textOf(said);
      expect(saidText).toContain('Sent to the player as 🎓 Coach Sam.');
      expect(saidText).toContain('Develop your pieces.');
      expect(harness.coach.state(gameId)?.messages[0]).toMatchObject({
        role: 'coach',
        text: 'Develop your pieces.',
        ply: 0
      });

      await client.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e4' }
      });
      const lastId = harness.coach.state(gameId)?.messages.at(-1)?.id;
      const moved = await client.callTool({
        name: 'wait_for_coach_event',
        arguments: { game_id: gameId, since_ply: 0, timeout_seconds: 5 }
      });
      const movedText = textOf(moved);
      expect(moved.isError).toBeFalsy();
      expect(movedText).toContain('1 new ply played (last move e4)');
      expect(movedText).toContain('Game');
      expect(lastId).toBeTruthy();

      // Wait on the current ply, then wake it with a player chat message.
      const waiting = client.callTool({
        name: 'wait_for_coach_event',
        arguments: {
          game_id: gameId,
          since_ply: 1,
          since_message_id: lastId,
          timeout_seconds: 5
        }
      });
      harness.coach.playerMessage(gameId, 'Why e4?');
      const woken = await waiting;
      const wokenText = textOf(woken);
      expect(wokenText).toContain('1 new player message');
      expect(wokenText).toContain('Why e4?');

      const timedOut = await client.callTool({
        name: 'wait_for_coach_event',
        arguments: {
          game_id: gameId,
          since_ply: 1,
          since_message_id: harness.coach.state(gameId)?.messages.at(-1)?.id,
          timeout_seconds: 1
        }
      });
      expect(textOf(timedOut)).toContain('No new player message or move within 1 seconds');
    } finally {
      await harness.close();
    }
  });

  it('runs the coach loop between an MCP client and the player chat bar', async () => {
    const server = await startServer();
    const client = new Client(
      { name: 'vitest', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(`${server.base}/mcp`)));
      const created = await post<CreateGameResponse>(server.base, '/api/games', {
        name: 'Alice',
        color: 'white'
      });
      const gameId = created.body.game.id;
      const token = created.body.token ?? '';

      const denied = await client.callTool({
        name: 'coach_game',
        arguments: { game_id: gameId, personality: 'club-coach' }
      });
      expect(denied.isError).toBe(true);
      expect(textOf(denied)).toMatch(/seat_token/iu);

      const brief = await client.callTool({
        name: 'coach_game',
        arguments: { game_id: gameId, personality: 'club-coach', seat_token: token }
      });
      expect(brief.isError).toBeFalsy();
      expect(textOf(brief)).toContain('Coach attached.');
      const attached = await getCoach(server.base, gameId, token);
      expect(attached.coach?.config.name).toBe('Coach Sam');

      const said = await client.callTool({
        name: 'coach_say',
        arguments: { game_id: gameId, message: 'Welcome to the game.', seat_token: token }
      });
      expect(said.isError).toBeFalsy();
      expect(textOf(said)).toContain('Sent to the player');
      const afterSay = await getCoach(server.base, gameId, token);
      expect(afterSay.coach?.messages).toHaveLength(1);
      const coachMessageId = afterSay.coach?.messages[0]?.id ?? '';

      const waiting = client.callTool({
        name: 'wait_for_coach_event',
        arguments: {
          game_id: gameId,
          since_ply: 0,
          since_message_id: coachMessageId,
          timeout_seconds: 5,
          seat_token: token
        }
      });
      const posted = await send(
        server.base,
        `/api/games/${gameId}/coach/messages`,
        { text: 'How is my opening?', token },
        'POST'
      );
      expect(posted.status).toBe(200);
      const wake = await waiting;
      const wakeText = textOf(wake);
      expect(wake.isError).toBeFalsy();
      expect(wakeText).toContain('1 new player message');
      expect(wakeText).toContain('How is my opening?');

      const reply = await client.callTool({
        name: 'coach_say',
        arguments: { game_id: gameId, message: 'Solid, keep developing.', seat_token: token }
      });
      expect(reply.isError).toBeFalsy();
      const final = await getCoach(server.base, gameId, token);
      expect(final.coach?.messages.map((message) => message.role)).toEqual([
        'coach',
        'player',
        'coach'
      ]);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
