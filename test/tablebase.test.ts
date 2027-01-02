import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { UserError } from '../src/errors.js';
import { createApp } from '../src/server/app.js';
import type { FetchLike } from '../src/shared/fetch.js';
import {
  moveOutcome,
  pieceCount,
  sideToMoveOutcome,
  TABLEBASE_MAX_PIECES,
  tablebaseTurn,
  tablebaseWinner,
  type TablebaseProbe,
  type TablebaseResponse
} from '../src/shared/tablebase.js';
import { GameStore } from '../src/store.js';
import {
  parseTablebasePayload,
  TablebaseService,
  type TablebaseRoutes
} from '../src/tablebase/service.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const ENDGAME_FEN = '8/8/8/8/8/2K5/4P3/7k w - - 0 1';

const TABLEBASE_PAYLOAD = {
  checkmate: false,
  stalemate: false,
  variant_win: false,
  variant_loss: false,
  insufficient_material: false,
  dtz: 1,
  precise_dtz: 1,
  dtm: 21,
  dtw: null,
  dtc: null,
  category: 'win',
  moves: [
    {
      uci: 'c3b4',
      san: 'Kb4',
      zeroing: false,
      conversion: false,
      checkmate: false,
      stalemate: false,
      dtz: -3,
      dtm: -10,
      category: 'loss'
    },
    {
      uci: 'e2e4',
      san: 'e4',
      zeroing: true,
      conversion: false,
      checkmate: false,
      stalemate: false,
      dtz: -2,
      dtm: -20,
      category: 'loss'
    },
    {
      uci: 'c3d4',
      san: 'Kd4',
      zeroing: false,
      conversion: false,
      checkmate: false,
      stalemate: false,
      dtz: -2,
      dtm: -20,
      category: 'loss'
    },
    {
      uci: 'e2e3',
      san: 'e3',
      zeroing: true,
      conversion: false,
      checkmate: false,
      stalemate: false,
      dtz: -2,
      dtm: -22,
      category: 'loss'
    },
    {
      uci: 'c3d2',
      san: 'Kd2',
      zeroing: false,
      conversion: false,
      checkmate: false,
      stalemate: false,
      dtz: 0,
      dtm: 0,
      category: 'draw'
    },
    {
      uci: 'e2e1',
      san: 'e1',
      zeroing: false,
      conversion: false,
      checkmate: false,
      stalemate: false,
      dtz: 1,
      dtm: 3,
      category: 'win'
    },
    { uci: '', san: 'broken', category: 'win' }
  ]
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

function expectProbe(value: TablebaseProbe | null): TablebaseProbe {
  if (value === null) throw new Error('Expected a tablebase probe');
  return value;
}

describe('tablebase helpers', { tags: ['unit'] }, () => {
  it('counts the pieces in a FEN', () => {
    expect(pieceCount(START_FEN)).toBe(32);
    expect(pieceCount(ENDGAME_FEN)).toBe(3);
    expect(pieceCount('8/8/8/8/8/8/4K3/7k b - - 0 1')).toBe(2);
  });

  it('maps categories to outcomes and winners', () => {
    expect(tablebaseTurn(ENDGAME_FEN)).toBe('white');
    expect(tablebaseTurn('8/8/8/8/8/2K5/4P3/7k b - - 0 1')).toBe('black');

    expect(sideToMoveOutcome('win')).toBe('win');
    expect(sideToMoveOutcome('loss')).toBe('loss');
    expect(sideToMoveOutcome('draw')).toBe('draw');
    expect(sideToMoveOutcome('cursed-win')).toBe('draw');
    expect(sideToMoveOutcome('blessed-loss')).toBe('draw');

    expect(moveOutcome('loss')).toBe('win');
    expect(moveOutcome('win')).toBe('loss');
    expect(moveOutcome('cursed-win')).toBe('draw');

    const probe = (category: TablebaseProbe['category']): TablebaseProbe => ({
      fen: ENDGAME_FEN,
      pieces: 3,
      category,
      dtz: null,
      dtm: null,
      checkmate: false,
      stalemate: false,
      insufficientMaterial: false,
      moves: []
    });
    expect(tablebaseWinner(probe('win'), 'white')).toBe('white');
    expect(tablebaseWinner(probe('win'), 'black')).toBe('black');
    expect(tablebaseWinner(probe('loss'), 'white')).toBe('black');
    expect(tablebaseWinner(probe('loss'), 'black')).toBe('white');
    expect(tablebaseWinner(probe('draw'), 'white')).toBeNull();
    expect(tablebaseWinner(probe('cursed-win'), 'white')).toBeNull();
    expect(TABLEBASE_MAX_PIECES).toBe(7);
  });

  it('rejects payloads without a known category', () => {
    expect(parseTablebasePayload(ENDGAME_FEN, 3, null)).toBeNull();
    expect(parseTablebasePayload(ENDGAME_FEN, 3, { category: 'unknown' })).toBeNull();
  });
});

describe('TablebaseService', () => {
  it('parses the probe and ranks winning moves before draws and losses', async () => {
    const calls: string[] = [];
    const service = new TablebaseService({
      fetchImpl: (url) => {
        calls.push(url);
        return fetchJson(TABLEBASE_PAYLOAD)(url);
      }
    });

    const probe = expectProbe(await service.probe(ENDGAME_FEN));

    expect(calls).toHaveLength(1);
    const requested = new URL(calls[0] ?? '');
    expect(requested.origin + requested.pathname).toBe('https://tablebase.lichess.ovh/standard');
    expect(requested.searchParams.get('fen')).toBe(ENDGAME_FEN);

    expect(probe).toMatchObject({
      fen: ENDGAME_FEN,
      pieces: 3,
      category: 'win',
      dtz: 1,
      dtm: 21,
      checkmate: false,
      stalemate: false,
      insufficientMaterial: false
    });
    expect(probe.moves).toHaveLength(6);
    const categories = probe.moves.map((move) => move.category);
    expect(categories).toEqual(['loss', 'loss', 'loss', 'loss', 'draw', 'win']);
    const winning = probe.moves.slice(0, 4);
    expect(winning.every((move) => move.category === 'loss')).toBe(true);
    expect(winning.map((move) => Math.abs(move.dtz ?? 0))).toEqual([2, 2, 2, 3]);
    const dtmAtTwo = winning
      .filter((move) => Math.abs(move.dtz ?? 0) === 2)
      .map((move) => Math.abs(move.dtm ?? 0));
    expect(dtmAtTwo).toHaveLength(3);
    expect(dtmAtTwo).toEqual(dtmAtTwo.toSorted((left, right) => left - right));
    expect(probe.moves.find((move) => move.san === 'Kd4')).toMatchObject({
      zeroing: false,
      checkmate: false
    });
    expect(probe.moves.find((move) => move.san === 'e4')).toMatchObject({
      uci: 'e2e4',
      category: 'loss',
      dtz: -2,
      dtm: -20,
      zeroing: true
    });
  });

  it('returns null without a request when the position has more than seven pieces', async () => {
    let fetches = 0;
    const service = new TablebaseService({
      fetchImpl: (url) => {
        fetches += 1;
        return fetchJson(TABLEBASE_PAYLOAD)(url);
      }
    });

    expect(await service.probe(START_FEN)).toBeNull();
    expect(fetches).toBe(0);
  });

  it('caches a position for the TTL and refetches once it expires', async () => {
    let now = 1_000;
    let fetches = 0;
    const service = new TablebaseService({
      now: () => now,
      cacheTtlMs: 60_000,
      fetchImpl: (url) => {
        fetches += 1;
        return fetchJson(TABLEBASE_PAYLOAD)(url);
      }
    });

    await service.probe(ENDGAME_FEN);
    await service.probe(ENDGAME_FEN);
    expect(fetches).toBe(1);

    now += 61_000;
    await service.probe(ENDGAME_FEN);
    expect(fetches).toBe(2);
  });

  it('refuses an invalid FEN before any request is made', async () => {
    let fetches = 0;
    const service = new TablebaseService({
      fetchImpl: (url) => {
        fetches += 1;
        return fetchJson(TABLEBASE_PAYLOAD)(url);
      }
    });

    await expect(service.probe('not a fen')).rejects.toThrow(UserError);
    expect(fetches).toBe(0);
  });

  it('reports rejected positions, HTTP, network, and parse failures', async () => {
    const rejected = new TablebaseService({ fetchImpl: fetchJson({ error: 'bad' }, 400) });
    await expect(rejected.probe(ENDGAME_FEN)).rejects.toThrow(/invalid or impossible/u);

    const notFound = new TablebaseService({ fetchImpl: fetchJson({ error: 'bad' }, 404) });
    await expect(notFound.probe(ENDGAME_FEN)).rejects.toThrow(/invalid or impossible/u);

    const serverError = new TablebaseService({ fetchImpl: fetchJson({ error: 'bad' }, 503) });
    await expect(serverError.probe(ENDGAME_FEN)).rejects.toThrow(/HTTP 503/u);

    const offline = new TablebaseService({
      fetchImpl: () => Promise.reject(new Error('socket hang up'))
    });
    await expect(offline.probe(ENDGAME_FEN)).rejects.toThrow(
      /Could not reach the tablebase: socket hang up/u
    );

    const garbled = new TablebaseService({
      fetchImpl: () =>
        Promise.resolve(new Response('not json', { headers: { 'content-type': 'text/plain' } }))
    });
    await expect(garbled.probe(ENDGAME_FEN)).rejects.toThrow(/unreadable response/u);

    const noCategory = new TablebaseService({ fetchImpl: fetchJson({ dtz: 0 }) });
    await expect(noCategory.probe(ENDGAME_FEN)).rejects.toThrow(/unreadable response/u);
  });

  it('keeps checkmate and insufficient-material flags from the payload', async () => {
    const service = new TablebaseService({
      fetchImpl: fetchJson({
        checkmate: true,
        stalemate: false,
        insufficient_material: true,
        category: 'loss',
        dtz: null,
        dtm: 0,
        moves: []
      })
    });

    const probe = expectProbe(await service.probe(ENDGAME_FEN));
    expect(probe).toMatchObject({
      category: 'loss',
      checkmate: true,
      insufficientMaterial: true,
      dtz: null,
      dtm: 0,
      moves: []
    });
  });
});

async function serveWith(
  tablebase: Readonly<TablebaseRoutes>
): Promise<{ base: string; close: () => Promise<void> }> {
  const store = new GameStore({ autoTick: false });
  const { app, mcpHandler } = createApp(store, { tablebase });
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

describe('tablebase routes', { tags: ['integration'] }, () => {
  const probe: TablebaseProbe = {
    fen: ENDGAME_FEN,
    pieces: 3,
    category: 'win',
    dtz: 1,
    dtm: 21,
    checkmate: false,
    stalemate: false,
    insufficientMaterial: false,
    moves: []
  };

  it('answers with the probe for a position with seven pieces or fewer', async () => {
    const seen: string[] = [];
    const server = await serveWith({
      probe: (fen) => {
        seen.push(fen);
        return Promise.resolve({ ...probe, fen });
      }
    });
    try {
      const { status, body } = await getJson<TablebaseResponse>(
        `${server.base}/api/tablebase?fen=${encodeURIComponent(ENDGAME_FEN)}`
      );
      expect(status).toBe(200);
      expect(seen).toEqual([ENDGAME_FEN]);
      expect(body).toMatchObject({ tablebase: { pieces: 3, category: 'win' } });
    } finally {
      await server.close();
    }
  });

  it('answers tablebase null with a reason for more than seven pieces without probing', async () => {
    let called = false;
    const server = await serveWith({
      probe: () => {
        called = true;
        return Promise.resolve(probe);
      }
    });
    try {
      const { status, body } = await getJson<TablebaseResponse>(
        `${server.base}/api/tablebase?fen=${encodeURIComponent(START_FEN)}`
      );
      expect(status).toBe(200);
      expect(body).toEqual({ tablebase: null, reason: 'more-than-seven-pieces' });
      expect(called).toBe(false);
    } finally {
      await server.close();
    }
  });

  it('rejects a missing or invalid FEN with 400 and forwards probe failures', async () => {
    const server = await serveWith({
      probe: () => Promise.reject(new UserError('The tablebase cannot analyse this position.'))
    });
    try {
      const missing = await getJson<{ error: string }>(`${server.base}/api/tablebase`);
      expect(missing.status).toBe(400);
      const invalid = await getJson<{ error: string }>(
        `${server.base}/api/tablebase?fen=not-a-fen`
      );
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toMatch(/not a valid FEN/u);

      const failed = await getJson<{ error: string }>(
        `${server.base}/api/tablebase?fen=${encodeURIComponent(ENDGAME_FEN)}`
      );
      expect(failed.status).toBe(400);
      expect(failed.body.error).toContain('The tablebase cannot analyse this position.');
    } finally {
      await server.close();
    }
  });
});
