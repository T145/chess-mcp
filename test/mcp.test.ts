import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';

import type { BotInstallStatus } from '../src/bots/seat.js';
import { createMcpServer } from '../src/mcp.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { FetchLike } from '../src/shared/fetch.js';
import { GameStore } from '../src/store.js';
import { TablebaseService, type TablebaseRoutes } from '../src/tablebase/service.js';
import { textOf, type ToolCaller } from './mcpResult.js';

function gameIdFrom(text: string): string {
  const id = /Created game ([a-f0-9]{8})/u.exec(text)?.[1];
  if (!id) throw new Error(`No game id in: ${text}`);
  return id;
}

function tokenFrom(text: string): string {
  const token = /Seat token: ([a-f0-9]+)/u.exec(text)?.[1];
  if (!token) throw new Error(`No token in: ${text}`);
  return token;
}

interface Harness {
  store: GameStore;
  profiles: ProfileStore;
  connect: () => Promise<Client>;
  close: () => Promise<void>;
}

function setup(
  bots: Readonly<BotInstallStatus> | null = null,
  tablebase: Readonly<TablebaseRoutes> | null = null
): Harness {
  const profiles = new ProfileStore();
  const store = new GameStore({ profiles });
  const handler = createMcpHandler(() =>
    createMcpServer(store, null, profiles, null, bots, null, null, tablebase)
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
  };

  return { store, profiles, connect, close };
}

async function createSeatedGame(a: ToolCaller, b: ToolCaller) {
  const created = await a.callTool({
    name: 'create_game',
    arguments: { as: 'white', name: 'Alice' }
  });
  const createdText = textOf(created);
  const gameId = gameIdFrom(createdText);
  const whiteToken = tokenFrom(createdText);

  const joined = await b.callTool({
    name: 'join_game',
    arguments: { game_id: gameId, seat: 'black', name: 'Bob' }
  });
  const blackToken = tokenFrom(textOf(joined));

  return { gameId, whiteToken, blackToken };
}

describe('MCP tools', { tags: ['integration'] }, () => {
  it('tells a connecting client how to play before any tool call', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      expect(a.getInstructions()?.trim()).toBeTruthy();
    } finally {
      await harness.close();
    }
  });

  it('signs up and reuses its session token across games', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const b = await harness.connect();

      const created = await a.callTool({
        name: 'signup',
        arguments: { username: 'alice', password: 'correct horse', name: 'Alice' }
      });
      const createdText = textOf(created);
      expect(created.isError).toBeFalsy();
      expect(createdText).toContain('Created account @alice');
      const profileId = /Profile id: ([a-f0-9]{8})/u.exec(createdText)?.[1];
      const profileToken = /Session token: ([a-f0-9]+)/u.exec(createdText)?.[1];
      expect(profileId).toBeTruthy();
      expect(profileToken).toBeTruthy();
      if (!profileId || !profileToken) throw new Error('No profile id or session token');

      // Attach a seat to the account without repeating the display name.
      const first = await a.callTool({
        name: 'create_game',
        arguments: { as: 'white', profile_token: profileToken }
      });
      const firstText = textOf(first);
      expect(first.isError).toBeFalsy();
      expect(firstText).toContain('Alice');
      const firstId = gameIdFrom(firstText);
      expect(harness.store.getPublic(firstId).seats.white.profileId).toBe(profileId);

      const joinedFirst = await b.callTool({
        name: 'join_game',
        arguments: { game_id: firstId, seat: 'black', name: 'Bob' }
      });
      expect(tokenFrom(textOf(joinedFirst))).toBeTruthy();

      // The profile token itself is the seat token for White.
      const moved = await a.callTool({
        name: 'make_move',
        arguments: { game_id: firstId, move: 'e4', seat_token: profileToken }
      });
      expect(moved.isError).toBeFalsy();
      expect(textOf(moved)).toContain('Played e4.');

      // ...and for Black in a second game.
      const second = await a.callTool({
        name: 'create_game',
        arguments: { as: 'black', profile_token: profileToken }
      });
      const secondId = gameIdFrom(textOf(second));
      const joinedSecond = await b.callTool({
        name: 'join_game',
        arguments: { game_id: secondId, seat: 'white', name: 'Bob' }
      });
      const bobToken = tokenFrom(textOf(joinedSecond));
      const whiteMove = await b.callTool({
        name: 'make_move',
        arguments: { game_id: secondId, move: 'd4', seat_token: bobToken }
      });
      expect(whiteMove.isError).toBeFalsy();
      const blackMove = await a.callTool({
        name: 'make_move',
        arguments: { game_id: secondId, move: 'd5', seat_token: profileToken }
      });
      expect(blackMove.isError).toBeFalsy();

      const profile = await a.callTool({
        name: 'get_profile',
        arguments: { profile_token: profileToken }
      });
      const profileText = textOf(profile);
      expect(profileText).toContain(profileId);
      expect(profileText).toContain(firstId);
      expect(profileText).toContain(secondId);
      expect(profileText).toContain('Games (2)');

      const signedIn = await a.callTool({
        name: 'signin',
        arguments: { username: 'alice', password: 'correct horse' }
      });
      const signInText = textOf(signedIn);
      expect(signedIn.isError).toBeFalsy();
      expect(signInText).toContain('Signed in as @alice');
      expect(signInText).toContain(profileId);
      const secondSession = /Session token: ([a-f0-9]+)/u.exec(signInText)?.[1];
      expect(secondSession).toBeTruthy();
      if (!secondSession) throw new Error('No sign-in session token');

      const again = await a.callTool({
        name: 'get_profile',
        arguments: { profile_token: secondSession }
      });
      expect(textOf(again)).toContain(firstId);

      const badPassword = await a.callTool({
        name: 'signin',
        arguments: { username: 'alice', password: 'wrong password' }
      });
      expect(badPassword.isError).toBe(true);
      expect(textOf(badPassword)).toMatch(/invalid username or password/iu);

      const signedOut = await a.callTool({
        name: 'signout',
        arguments: { session_token: profileToken }
      });
      expect(textOf(signedOut)).toContain('Signed out.');
      const afterSignout = await a.callTool({
        name: 'get_profile',
        arguments: { profile_token: profileToken }
      });
      expect(afterSignout.isError).toBe(true);

      const invalid = await a.callTool({
        name: 'create_game',
        arguments: { as: 'white', profile_token: 'bad-token' }
      });
      expect(invalid.isError).toBe(true);
      expect(textOf(invalid)).toMatch(/invalid session token/iu);
    } finally {
      await harness.close();
    }
  });

  it('creates, joins, and plays moves with seat tokens', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const b = await harness.connect();
      const { gameId, whiteToken, blackToken } = await createSeatedGame(a, b);

      const moved = await a.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e4', seat_token: whiteToken }
      });
      expect(moved.isError).toBeFalsy();
      expect(textOf(moved)).toContain('Played e4.');
      expect(textOf(moved)).toContain('Black to move.');

      const outOfTurn = await a.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e5', seat_token: whiteToken }
      });
      expect(outOfTurn.isError).toBe(true);
      expect(textOf(outOfTurn)).toMatch(/black's turn/iu);

      const illegal = await b.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e9', seat_token: blackToken }
      });
      expect(illegal.isError).toBe(true);
      expect(textOf(illegal)).toMatch(/illegal move/iu);
    } finally {
      await harness.close();
    }
  });

  it('waits for the opponent and returns the updated board', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const b = await harness.connect();
      const { gameId, whiteToken, blackToken } = await createSeatedGame(a, b);

      await a.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e4', seat_token: whiteToken }
      });

      const waiting = a.callTool({
        name: 'wait_for_move',
        arguments: {
          game_id: gameId,
          since_ply: 1,
          timeout_seconds: 5,
          seat_token: whiteToken
        }
      });

      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });
      const blackMove = await b.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e5', seat_token: blackToken }
      });
      expect(blackMove.isError).toBeFalsy();

      const result = await waiting;
      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain('Move received.');
      expect(textOf(result)).toContain('e5');
      expect(textOf(result)).toContain('White to move.');
    } finally {
      await harness.close();
    }
  });

  it('returns immediately from wait_for_move when it is the caller’s turn', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const b = await harness.connect();
      const { gameId, whiteToken } = await createSeatedGame(a, b);

      const result = await a.callTool({
        name: 'wait_for_move',
        arguments: { game_id: gameId, seat_token: whiteToken, timeout_seconds: 5 }
      });

      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain('It is your turn.');
      expect(textOf(result)).toContain('White to move.');
    } finally {
      await harness.close();
    }
  });

  it('lists games and returns full game state', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const b = await harness.connect();
      const { gameId } = await createSeatedGame(a, b);

      const list = await a.callTool({ name: 'list_games', arguments: {} });
      expect(textOf(list)).toContain(gameId);
      expect(textOf(list)).toContain('Alice');
      expect(textOf(list)).toContain('Bob');

      const state = await a.callTool({ name: 'get_game', arguments: { game_id: gameId } });
      expect(textOf(state)).toContain(`Game ${gameId}`);
      expect(textOf(state)).toContain('FEN:');
      expect(textOf(state)).toContain('Legal moves');

      const missing = await a.callTool({ name: 'get_game', arguments: { game_id: 'deadbeef' } });
      expect(missing.isError).toBe(true);
      expect(textOf(missing)).toMatch(/not found/iu);
    } finally {
      await harness.close();
    }
  });

  it('lists only the games in progress when asked for active games', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const b = await harness.connect();
      const { gameId, whiteToken } = await createSeatedGame(a, b);

      const active = await a.callTool({ name: 'list_active_games', arguments: {} });
      expect(textOf(active)).toContain(gameId);

      const resigned = await a.callTool({
        name: 'resign',
        arguments: { game_id: gameId, seat_token: whiteToken }
      });
      expect(resigned.isError).toBeFalsy();

      // A finished game keeps its id in the full list, which is what review_game
      // takes, and leaves the active one.
      const all = await a.callTool({ name: 'list_games', arguments: {} });
      expect(textOf(all)).toContain(gameId);
      const remaining = await a.callTool({ name: 'list_active_games', arguments: {} });
      expect(textOf(remaining)).not.toContain(gameId);
      expect(textOf(remaining)).toContain('No active games');
    } finally {
      await harness.close();
    }
  });

  it('negotiates draws and resignations', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const b = await harness.connect();
      const first = await createSeatedGame(a, b);

      await a.callTool({
        name: 'draw',
        arguments: { game_id: first.gameId, action: 'offer', seat_token: first.whiteToken }
      });
      const accepted = await b.callTool({
        name: 'draw',
        arguments: { game_id: first.gameId, action: 'accept', seat_token: first.blackToken }
      });
      expect(textOf(accepted)).toContain('Draw accepted.');
      expect(textOf(accepted)).toContain('Draw — agreement.');

      const second = await createSeatedGame(a, b);
      const resigned = await b.callTool({
        name: 'resign',
        arguments: { game_id: second.gameId, seat_token: second.blackToken }
      });
      expect(textOf(resigned)).toContain('Resigned.');
      expect(textOf(resigned)).toContain('White wins');
    } finally {
      await harness.close();
    }
  });

  it('keeps move notes private to their author until the game ends', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const b = await harness.connect();
      const { gameId, whiteToken, blackToken } = await createSeatedGame(a, b);

      const note = 'Taking the centre; watch ...d5';
      const moved = await a.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e4', seat_token: whiteToken, note }
      });
      expect(moved.isError).toBeFalsy();
      // The author gets its own note echoed back.
      expect(textOf(moved)).toContain(`Last move note: ${note}`);

      // ...and can read it again by identifying itself with the seat token.
      const own = await a.callTool({
        name: 'get_game',
        arguments: { game_id: gameId, seat_token: whiteToken }
      });
      expect(textOf(own)).toContain(`Last move note: ${note}`);
      expect(textOf(own)).toContain(`1. e4 {${note}}`);

      // The opponent sees the move but not the reasoning.
      const opponent = await b.callTool({
        name: 'get_game',
        arguments: { game_id: gameId, seat_token: blackToken }
      });
      expect(textOf(opponent)).toContain('Last move: e4 (e2e4)');
      expect(textOf(opponent)).not.toContain(note);
      expect(textOf(opponent)).not.toContain('{');

      // Nor does a spectator with no seat token, even mid-game.
      const spectator = await b.callTool({ name: 'get_game', arguments: { game_id: gameId } });
      expect(textOf(spectator)).not.toContain(note);

      // A bare `seat` cannot be used to impersonate a claimed seat either.
      const impersonation = await b.callTool({
        name: 'wait_for_move',
        arguments: { game_id: gameId, seat: 'white' }
      });
      expect(impersonation.isError).toBe(true);
      expect(textOf(impersonation)).toContain('seat_token');

      const waited = await b.callTool({
        name: 'wait_for_move',
        arguments: { game_id: gameId, seat_token: blackToken }
      });
      expect(textOf(waited)).not.toContain(note);

      // Once the game is over the notes become public.
      await b.callTool({
        name: 'resign',
        arguments: { game_id: gameId, seat_token: blackToken }
      });
      const finished = await b.callTool({ name: 'get_game', arguments: { game_id: gameId } });
      expect(textOf(finished)).toContain(`Last move note: ${note}`);
      expect(textOf(finished)).toContain(`1. e4 {${note}}`);
    } finally {
      await harness.close();
    }
  });

  it('creates clocked games from a preset and rejects unknown presets', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();

      const created = await a.callTool({
        name: 'create_game',
        arguments: { as: 'white', name: 'Alice', time_control: '3+2' }
      });
      const text = textOf(created);
      expect(created.isError).toBeFalsy();
      expect(text).toContain('Clock: 3 + 2 (+2s) — White');

      const gameId = gameIdFrom(text);
      expect(harness.store.getPublic(gameId).clock).toMatchObject({
        category: 'blitz',
        label: '3 + 2',
        baseMs: 180_000,
        incrementMs: 2_000,
        turn: 'white'
      });

      const bad = await a.callTool({
        name: 'create_game',
        arguments: { as: 'white', name: 'Alice', time_control: '99+1' }
      });
      expect(bad.isError).toBe(true);
      expect(textOf(bad)).toMatch(/unknown time control/iu);
    } finally {
      await harness.close();
    }
  });

  it('seats a bot opposite the agent, and rejects bot seats it cannot fill', async () => {
    const harness = setup({ installed: () => true });
    try {
      const a = await harness.connect();

      const created = await a.callTool({
        name: 'create_game',
        arguments: { as: 'white', name: 'Cline', bot: 'maia3', bot_rating: 1700 }
      });
      const text = textOf(created);
      expect(created.isError).toBeFalsy();
      expect(text).toContain('Maia-3 1700 (bot)');
      const gameId = gameIdFrom(text);
      const game = harness.store.getPublic(gameId);
      expect(game.seats.white).toEqual({ kind: 'llm', name: 'Cline' });
      expect(game.seats.black).toEqual({
        kind: 'bot',
        name: 'Maia-3 1700',
        bot: { presetId: 'maia3', rating: 1700 }
      });

      // The agent plays its own seat with the token it was handed.
      const moved = await a.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e4', seat_token: tokenFrom(text) }
      });
      expect(moved.isError).toBeFalsy();
      expect(textOf(moved)).toContain('Played e4.');

      // A hotseat game has no seat to put the bot on, and the rejected request
      // leaves no game behind.
      const hotseat = await a.callTool({
        name: 'create_game',
        arguments: { as: 'none', name: 'Hotseat', bot: 'maia3' }
      });
      expect(hotseat.isError).toBe(true);
      expect(textOf(hotseat)).toMatch(/needs a side/iu);
      expect(harness.store.list()).toHaveLength(1);
    } finally {
      await harness.close();
    }
  });

  it('refuses to seat a bot when the server runs without bots', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const refused = await a.callTool({
        name: 'create_game',
        arguments: { as: 'white', name: 'Cline', bot: 'maia3' }
      });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toMatch(/bots are disabled/iu);
      expect(harness.store.list()).toHaveLength(0);
    } finally {
      await harness.close();
    }
  });

  it('shows a hotseat operator all of its own notes', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const created = await a.callTool({
        name: 'create_game',
        arguments: { as: 'none', name: 'Hotseat' }
      });
      const gameId = gameIdFrom(textOf(created));

      await a.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e4', note: 'Hotseat plan' }
      });

      // One operator plays both colours, so every note is its own.
      const state = await a.callTool({ name: 'get_game', arguments: { game_id: gameId } });
      expect(textOf(state)).toContain('Last move note: Hotseat plan');

      const waited = await a.callTool({
        name: 'wait_for_move',
        arguments: { game_id: gameId, seat: 'black' }
      });
      expect(waited.isError).toBeFalsy();
      expect(textOf(waited)).toContain('Last move note: Hotseat plan');
    } finally {
      await harness.close();
    }
  });

  it('supports open hotseat games without tokens', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const created = await a.callTool({
        name: 'create_game',
        arguments: { as: 'none', name: 'Hotseat' }
      });
      const text = textOf(created);
      const gameId = gameIdFrom(text);
      expect(text).toContain('Both seats are open');

      const moved = await a.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e4' }
      });
      expect(textOf(moved)).toContain('Played e4.');

      const resigned = await a.callTool({
        name: 'resign',
        arguments: { game_id: gameId, seat: 'white' }
      });
      expect(textOf(resigned)).toContain('Black wins');
    } finally {
      await harness.close();
    }
  });

  it('creates a game from a custom starting FEN', async () => {
    const harness = setup();
    try {
      const a = await harness.connect();
      const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
      const created = await a.callTool({
        name: 'create_game',
        arguments: { as: 'white', name: 'Alice', fen }
      });
      const text = textOf(created);
      expect(text).toContain(`FEN: ${fen}`);
      expect(text).toContain('Legal moves (6)');
      const gameId = gameIdFrom(text);

      const invalid = await a.callTool({
        name: 'create_game',
        arguments: { as: 'white', name: 'Alice', fen: 'nonsense' }
      });
      expect(invalid.isError).toBe(true);
      expect(textOf(invalid)).toMatch(/valid FEN/iu);

      const played = await a.callTool({
        name: 'make_move',
        arguments: { game_id: gameId, move: 'e4', seat_token: tokenFrom(text) }
      });
      expect(played.isError).toBeFalsy();
      expect(textOf(played)).toContain('Played e4.');
    } finally {
      await harness.close();
    }
  });
});

describe('probe_tablebase tool', { tags: ['integration'] }, () => {
  const ENDGAME_FEN = '8/8/8/8/8/2K5/4P3/7k w - - 0 1';
  const PAYLOAD = {
    checkmate: false,
    stalemate: false,
    insufficient_material: false,
    dtz: 1,
    dtm: 21,
    category: 'win',
    moves: [
      {
        uci: 'e2e4',
        san: 'e4',
        zeroing: true,
        checkmate: false,
        dtz: -2,
        dtm: -20,
        category: 'loss'
      },
      {
        uci: 'c3d2',
        san: 'Kd2',
        zeroing: false,
        checkmate: false,
        dtz: 0,
        dtm: 0,
        category: 'draw'
      }
    ]
  };

  function tablebase(payload: unknown = PAYLOAD, status = 200): TablebaseService {
    const fetchImpl: FetchLike = () =>
      Promise.resolve(
        new Response(JSON.stringify(payload), {
          status,
          headers: { 'content-type': 'application/json' }
        })
      );
    return new TablebaseService({ fetchImpl });
  }

  it('reports the verdict, distances, and moves for a small endgame', async () => {
    const harness = setup(null, tablebase());
    try {
      const client = await harness.connect();
      const result = await client.callTool({
        name: 'probe_tablebase',
        arguments: { fen: ENDGAME_FEN }
      });
      expect(result.isError).toBeFalsy();
      const text = textOf(result);
      expect(text).toContain('Tablebase: 3 pieces; white to move.');
      expect(text).toContain('Result for white: win (category: win) (DTZ 1, DTM 21).');
      expect(text).toContain('1. e4 (e2e4) — win, DTZ 2, DTM 20, zeroing');
      expect(text).toContain('2. Kd2 (c3d2) — draw, DTZ 0, DTM 0');
    } finally {
      await harness.close();
    }
  });

  it('answers plainly for a position with more than seven pieces', async () => {
    let fetches = 0;
    const service = new TablebaseService({
      fetchImpl: () => {
        fetches += 1;
        return Promise.reject(new Error('should not be called'));
      }
    });
    const harness = setup(null, service);
    try {
      const client = await harness.connect();
      const result = await client.callTool({
        name: 'probe_tablebase',
        arguments: {
          fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
        }
      });
      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain('More than seven pieces');
      expect(fetches).toBe(0);
    } finally {
      await harness.close();
    }
  });

  it('reports a rejected position as a tool error', async () => {
    const harness = setup(null, tablebase({ error: 'bad' }, 400));
    try {
      const client = await harness.connect();
      const result = await client.callTool({
        name: 'probe_tablebase',
        arguments: { fen: ENDGAME_FEN }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/invalid or impossible/u);
    } finally {
      await harness.close();
    }
  });

  it('is disabled when no tablebase is wired in', async () => {
    const harness = setup();
    try {
      const client = await harness.connect();
      const result = await client.callTool({
        name: 'probe_tablebase',
        arguments: { fen: ENDGAME_FEN }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('The tablebase is not enabled on this server.');
    } finally {
      await harness.close();
    }
  });
});
