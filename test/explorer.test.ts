import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { UserError } from '../src/errors.js';
import { localExplorer } from '../src/explorer/local.js';
import {
  ExplorerService,
  normaliseExplorerFen,
  parseMastersPayload,
  type ExplorerRoutes
} from '../src/explorer/service.js';
import { createApp } from '../src/server/app.js';
import type { FetchLike } from '../src/shared/fetch.js';
import type { ExplorerPosition, ExplorerResponse } from '../src/shared/explorer.js';
import type { Color } from '../src/shared/protocol.js';
import { GameStore } from '../src/store.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

const MASTERS_PAYLOAD = {
  white: 958331,
  draws: 1346565,
  black: 692516,
  moves: [
    {
      uci: 'd2d4',
      san: 'd4',
      averageRating: 2405,
      white: 342556,
      draws: 488326,
      black: 239633
    },
    {
      uci: 'e2e4',
      san: 'e4',
      averageRating: 2390,
      white: 431551,
      draws: 610338,
      black: 326236
    },
    { uci: '', san: 'bad', white: 1, draws: 1, black: 1 }
  ],
  topGames: [
    {
      uci: 'e2e4',
      id: 'dfYKaW8J',
      winner: null,
      white: { name: 'Carlsen, M.', rating: 2839 },
      black: { name: 'Nakamura, Hi', rating: 2816 },
      year: 2025,
      month: '2025-10'
    },
    {
      uci: 'e2e4',
      id: 'bjSF8DMw',
      winner: 'white',
      white: { name: 'Early, A.', rating: 'unknown' },
      black: { name: 'Rated, B.' },
      year: 2025,
      month: null
    }
  ],
  opening: { eco: 'A00', name: 'Start position' }
};

function fetchJson(payload: unknown, status = 200): FetchLike {
  return () =>
    Promise.resolve(
      new Response(JSON.stringify(payload), {
        status,
        headers: { 'content-type': 'application/json' }
      })
    );
}

function expectPosition(value: ExplorerPosition | null): ExplorerPosition {
  if (value === null) throw new Error('Expected explorer statistics');
  return value;
}

describe('ExplorerService', () => {
  it('parses master moves, percentages, notable games, and the opening', async () => {
    const calls: string[] = [];
    const service = new ExplorerService({
      fetchImpl: (url) => {
        calls.push(url);
        return fetchJson(MASTERS_PAYLOAD)(url);
      }
    });

    const position = expectPosition(await service.masters(START_FEN));

    expect(calls).toHaveLength(1);
    const requested = new URL(calls[0] ?? '');
    expect(requested.origin + requested.pathname).toBe('https://explorer.lichess.ovh/masters');
    expect(requested.searchParams.get('fen')).toBe(START_FEN);
    expect(requested.searchParams.get('topGames')).toBe('5');
    expect(requested.searchParams.get('moves')).toBe('12');

    expect(position.source).toBe('masters');
    expect(position.fen).toBe(START_FEN);
    expect(position.opening).toEqual({ eco: 'A00', name: 'Start position' });
    expect(position.totalGames).toBe(2_997_412);
    expect(position.moves.map((move) => move.san)).toEqual(['e4', 'd4']);
    const e4 = position.moves[0];
    expect(e4).toMatchObject({
      uci: 'e2e4',
      games: 1_368_125,
      white: 431_551,
      draws: 610_338,
      black: 326_236,
      whitePct: 31.5,
      drawPct: 44.6,
      blackPct: 23.8,
      averageRating: 2390
    });

    expect(position.topGames).toHaveLength(2);
    expect(position.topGames[0]).toEqual({
      id: 'dfYKaW8J',
      uci: 'e2e4',
      whiteName: 'Carlsen, M.',
      whiteRating: 2839,
      blackName: 'Nakamura, Hi',
      blackRating: 2816,
      winner: null,
      year: 2025,
      month: '2025-10'
    });
    // Missing or malformed ratings degrade to null; the winner still reads.
    expect(position.topGames[1]).toMatchObject({
      id: 'bjSF8DMw',
      whiteRating: null,
      blackRating: null,
      winner: 'white',
      month: null
    });
  });

  it('rejects a payload that is not a JSON object', () => {
    expect(parseMastersPayload(START_FEN, null)).toBeNull();
    expect(parseMastersPayload(START_FEN, [])).toBeNull();
    expect(parseMastersPayload(START_FEN, 'nope')).toBeNull();
  });

  it('caches a position for the TTL and refetches once it expires', async () => {
    let now = 1_000;
    let fetches = 0;
    const service = new ExplorerService({
      now: () => now,
      cacheTtlMs: 60_000,
      fetchImpl: (url) => {
        fetches += 1;
        return fetchJson(MASTERS_PAYLOAD)(url);
      }
    });

    await service.masters(START_FEN);
    await service.masters(START_FEN);
    expect(fetches).toBe(1);

    now += 61_000;
    await service.masters(START_FEN);
    expect(fetches).toBe(2);
  });

  it('refuses an invalid FEN before any request is made', async () => {
    let fetches = 0;
    const service = new ExplorerService({
      fetchImpl: (url) => {
        fetches += 1;
        return fetchJson(MASTERS_PAYLOAD)(url);
      }
    });

    await expect(service.masters('not a fen')).rejects.toThrow(UserError);
    expect(fetches).toBe(0);
  });

  it('reports HTTP, network, and unreadable-response failures as UserErrors', async () => {
    const httpFailure = new ExplorerService({ fetchImpl: fetchJson({ error: 'bad' }, 503) });
    await expect(httpFailure.masters(START_FEN)).rejects.toThrow(/HTTP 503/u);

    const offline = new ExplorerService({
      fetchImpl: () => Promise.reject(new Error('socket hang up'))
    });
    await expect(offline.masters(START_FEN)).rejects.toThrow(
      /Could not reach the game explorer: socket hang up/u
    );

    const garbled = new ExplorerService({
      fetchImpl: () =>
        Promise.resolve(new Response('not json', { headers: { 'content-type': 'text/plain' } }))
    });
    await expect(garbled.masters(START_FEN)).rejects.toThrow(/unreadable response/u);

    const notObject = new ExplorerService({ fetchImpl: fetchJson([1, 2, 3]) });
    await expect(notObject.masters(START_FEN)).rejects.toThrow(/unreadable response/u);
  });

  it('normalises a FEN through chess.js', () => {
    expect(
      normaliseExplorerFen('  rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1  ')
    ).toBe(START_FEN);
    expect(() => normaliseExplorerFen('nope')).toThrow(UserError);
  });
});

function archive(): GameStore {
  const store = new GameStore({ autoTick: false });
  const whiteWin = seatGame(store);
  playLine(store, whiteWin, ['e4', 'e5']);
  finish(store, whiteWin, 'white');

  const blackWin = seatGame(store);
  playLine(store, blackWin, ['d4', 'd5']);
  finish(store, blackWin, 'black');

  const drawn = seatGame(store);
  playLine(store, drawn, ['e4', 'c5']);
  finish(store, drawn, 'draw');

  // An unfinished game has no result and must not skew the split.
  const running = seatGame(store);
  playLine(store, running, ['e4']);
  return store;
}

interface Creation {
  readonly id: string;
  readonly whiteToken: string;
  readonly blackToken: string;
}

function seatGame(store: Readonly<GameStore>): Creation {
  const created = store.create({ as: 'white', name: 'Alice', kind: 'human' });
  const joined = store.join(created.game.id, 'black', 'Bob', 'human');
  if (created.token === null) throw new Error('Expected a white seat token');
  return { id: created.game.id, whiteToken: created.token, blackToken: joined.token };
}

function playLine(
  store: Readonly<GameStore>,
  game: Readonly<Creation>,
  moves: readonly string[]
): void {
  let turn: Color = 'white';
  for (const san of moves) {
    store.move(game.id, san, turn === 'white' ? game.whiteToken : game.blackToken);
    turn = turn === 'white' ? 'black' : 'white';
  }
}

function finish(
  store: Readonly<GameStore>,
  game: Readonly<Creation>,
  winner: 'white' | 'black' | 'draw'
): void {
  if (winner === 'white') store.resign(game.id, game.blackToken);
  else if (winner === 'black') store.resign(game.id, game.whiteToken);
  else {
    store.draw(game.id, 'offer', game.whiteToken);
    store.draw(game.id, 'accept', game.blackToken);
  }
}

describe('localExplorer', { tags: ['unit'] }, () => {
  it('aggregates continuations and results from saved finished games', () => {
    const store = archive();

    const start = localExplorer(store.list(), START_FEN);

    expect(start.source).toBe('local');
    expect(start.totalGames).toBe(3);
    expect(start.moves).toHaveLength(2);
    expect(start.moves[0]).toMatchObject({
      uci: 'e2e4',
      san: 'e4',
      games: 2,
      white: 1,
      draws: 1,
      black: 0,
      whitePct: 50,
      drawPct: 50,
      blackPct: 0
    });
    expect(start.moves[1]).toMatchObject({
      uci: 'd2d4',
      san: 'd4',
      games: 1,
      white: 0,
      draws: 0,
      black: 1,
      whitePct: 0,
      drawPct: 0,
      blackPct: 100
    });
    expect(start.topGames).toHaveLength(3);
    expect(start.topGames.map((game) => game.uci).toSorted()).toEqual(['d2d4', 'e2e4', 'e2e4']);
    expect(start.topGames.find((game) => game.blackName === 'Bob')?.whiteName).toBeDefined();
  });

  it('answers for a later position with the moves played from it', () => {
    const store = archive();

    const afterE4 = localExplorer(store.list(), AFTER_E4_FEN);

    expect(afterE4.totalGames).toBe(2);
    expect(afterE4.moves.map((move) => move.san).toSorted()).toEqual(['c5', 'e5']);
    const e5 = afterE4.moves.find((move) => move.san === 'e5');
    expect(e5).toMatchObject({ games: 1, white: 1, whitePct: 100 });
  });

  it('counts a repeated position once per game, at its first visit', () => {
    const store = new GameStore({ autoTick: false });
    const game = seatGame(store);
    playLine(store, game, ['Nf3', 'Nf6', 'Ng1', 'Ng8']);
    finish(store, game, 'draw');

    const start = localExplorer(store.list(), START_FEN);

    expect(start.totalGames).toBe(1);
    expect(start.moves.map((move) => move.san)).toEqual(['Nf3']);
  });

  it('matches games that start from a custom FEN', () => {
    const store = new GameStore({ autoTick: false });
    store.importGame({
      white: 'Alice',
      black: 'Bob',
      initialFen: AFTER_E4_FEN,
      moves: ['e5', 'Nf3'],
      result: '1-0'
    });

    const afterE4 = localExplorer(store.list(), AFTER_E4_FEN);

    expect(afterE4.totalGames).toBe(1);
    expect(afterE4.moves[0]).toMatchObject({ san: 'e5', white: 1, whitePct: 100 });
  });

  it('returns an empty result for a position no saved game reaches or an invalid FEN', () => {
    const store = archive();
    const unreachable = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(localExplorer([], unreachable).totalGames).toBe(0);
    expect(localExplorer(store.list(), 'nonsense').totalGames).toBe(0);
  });
});

async function serve(
  store: Readonly<GameStore>,
  explorer: Readonly<ExplorerRoutes>
): Promise<{ base: string; close: () => Promise<void> }> {
  const { app, mcpHandler } = createApp(store, { explorer });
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

async function getJson<T>(url: string): Promise<{ status: number; body: T }> {
  const response = await fetch(url);
  return { status: response.status, body: (await response.json()) as T };
}

describe('explorer routes', { tags: ['integration'] }, () => {
  it('answers with master statistics and local statistics together', async () => {
    const store = new GameStore({ autoTick: false });
    const game = seatGame(store);
    playLine(store, game, ['e4', 'e5']);
    finish(store, game, 'white');
    const masters = {
      fen: START_FEN,
      source: 'masters' as const,
      opening: null,
      totalGames: 10,
      moves: [],
      topGames: []
    };
    const calls: string[] = [];
    const explorer: ExplorerRoutes = {
      masters: (fen) => {
        calls.push(fen);
        return Promise.resolve({ ...masters, fen });
      }
    };
    const server = await serve(store, explorer);
    try {
      const { status, body } = await getJson<ExplorerResponse>(
        `${server.base}/api/explorer?fen=${encodeURIComponent(START_FEN)}`
      );
      expect(status).toBe(200);
      expect(calls).toEqual([START_FEN]);
      expect(body.error).toBeNull();
      expect(body.masters).toMatchObject({ source: 'masters', totalGames: 10 });
      expect(body.local).toMatchObject({ source: 'local', totalGames: 1 });
      expect(body.local.moves[0]).toMatchObject({ san: 'e4', games: 1 });
    } finally {
      await server.close();
    }
  });

  it('keeps local statistics when the master database fails', async () => {
    const store = new GameStore({ autoTick: false });
    const explorer: ExplorerRoutes = {
      masters: () => Promise.reject(new UserError('Could not reach the game explorer: offline'))
    };
    const server = await serve(store, explorer);
    try {
      const { status, body } = await getJson<ExplorerResponse>(
        `${server.base}/api/explorer?fen=${encodeURIComponent(START_FEN)}`
      );
      expect(status).toBe(200);
      expect(body.masters).toBeNull();
      expect(body.error).toContain('Could not reach the game explorer');
      expect(body.local.source).toBe('local');
    } finally {
      await server.close();
    }
  });

  it('skips the master lookup when source=local', async () => {
    const store = new GameStore({ autoTick: false });
    let called = false;
    const explorer: ExplorerRoutes = {
      masters: () => {
        called = true;
        return Promise.reject(new Error('should not be called'));
      }
    };
    const server = await serve(store, explorer);
    try {
      const { status, body } = await getJson<ExplorerResponse>(
        `${server.base}/api/explorer?fen=${encodeURIComponent(START_FEN)}&source=local`
      );
      expect(status).toBe(200);
      expect(called).toBe(false);
      expect(body.masters).toBeNull();
      expect(body.error).toBeNull();
      expect(body.local.source).toBe('local');
    } finally {
      await server.close();
    }
  });

  it('rejects a missing or invalid FEN with 400', async () => {
    const store = new GameStore({ autoTick: false });
    const explorer: ExplorerRoutes = {
      masters: () => Promise.reject(new Error('should not be called'))
    };
    const server = await serve(store, explorer);
    try {
      const missing = await getJson<{ error: string }>(`${server.base}/api/explorer`);
      expect(missing.status).toBe(400);
      const invalid = await getJson<{ error: string }>(`${server.base}/api/explorer?fen=not-a-fen`);
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toMatch(/not a valid FEN/u);
    } finally {
      await server.close();
    }
  });
});
