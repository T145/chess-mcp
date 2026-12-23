import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { Chess } from 'chess.js';

import { botCacheDir, findOnPath, variantInstalled } from '../src/bots/cache.js';
import { BotDriver } from '../src/bots/driver.js';
import { boardHistory } from '../src/bots/history.js';
import { samplePolicy } from '../src/bots/policy.js';
import { seededRandom } from '../src/bots/random.js';
import { resolveBotSeat } from '../src/bots/seat.js';
import {
  pickBackend,
  botHashMb,
  botTuningOptions,
  type BotMoveContext,
  type BotSession
} from '../src/bots/runtime.js';
import {
  BOT_PRESETS,
  DEFAULT_BOT_PRESET,
  botDisplayName,
  findBotPreset,
  goTokens,
  isPresetSupported,
  resolveBotRating,
  searchFor,
  selectBotVariant,
  usableVariantsFor,
  variantsFor,
  type BotPreset,
  type BotVariant
} from '../src/shared/bots.js';
import { normalizeFen } from '../src/shared/openings.js';
import { parseSnapshot } from '../src/gameSnapshot.js';
import { GameStore } from '../src/store.js';

function preset(id: string): BotPreset {
  const found = findBotPreset(id);
  if (!found) throw new Error(`Missing preset ${id}`);
  return found;
}

async function until(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for the bot.');
    // oxlint-disable-next-line no-await-in-loop -- polling is the point of this helper
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}

/** A store with a human (white) and a bot (black) already seated. */
function seatedGame(): { store: GameStore; gameId: string; token: string } {
  const store = new GameStore({ autoTick: false });
  const created = store.create({ as: 'white', name: 'Human', kind: 'human' });
  store.fillBotSeat(created.game.id, 'black', {
    presetId: 'maia3',
    rating: 1500,
    seed: 123,
    name: 'Maia-3 1500'
  });
  if (!created.token) throw new Error('Expected a seat token.');
  return { store, gameId: created.game.id, token: created.token };
}

/** A session that answers every position with one fixed move. */
function fakeSession(move: string, record: (fen: string) => void): BotSession {
  return {
    engineName: 'fake',
    newGame: () => Promise.resolve(),
    dispose: () => Promise.resolve(),
    move: (fen) => {
      record(fen);
      return Promise.resolve(move);
    }
  };
}

/** A session that plays a fixed list of moves and records each call's context. */
function queuedSession(
  moves: readonly string[],
  record: (fen: string, context: Readonly<BotMoveContext> | undefined) => void
): BotSession {
  let index = 0;
  return {
    engineName: 'fake',
    newGame: () => Promise.resolve(),
    dispose: () => Promise.resolve(),
    move: (fen, _go, _timeoutMs, context) => {
      record(fen, context);
      const move = moves[index] ?? moves.at(-1) ?? '';
      index += 1;
      return Promise.resolve(move);
    }
  };
}

describe('board history', { tags: ['unit'] }, () => {
  it('returns the positions before the current one, oldest first, capped', () => {
    const chess = new Chess();
    const sans: string[] = [];
    for (const san of ['e4', 'e5', 'Nf3', 'Nc6']) {
      chess.move(san);
      sans.push(san);
    }

    const replay = new Chess();
    replay.move('e4');
    replay.move('e5');
    const afterE5 = replay.fen();
    replay.move('Nf3');
    const afterNf3 = replay.fen();

    expect(boardHistory(new Chess().fen(), sans, 2)).toEqual([afterE5, afterNf3]);
    expect(boardHistory(new Chess().fen(), [], 8)).toEqual([]);
  });

  it('ignores an unparsable move instead of throwing', () => {
    expect(boardHistory(new Chess().fen(), ['e4', 'e5', 'nonsense'], 8)).toHaveLength(1);
  });
});

describe('bot catalog', { tags: ['unit'] }, () => {
  it('exposes the Maia-3 ladder and defaults to 1500', () => {
    const maia = preset('maia3');
    expect(maia.ratings).toContain(600);
    expect(maia.ratings).toContain(2600);
    expect(maia.defaultRating).toBe(1500);
    expect(maia.kind).toBe('onnx');
    expect(maia.assets[0]?.file).toBe('maia3_79m.onnx');
    expect(DEFAULT_BOT_PRESET.id).toBe('maia3');
  });

  it('rejects ratings outside a ladder and ignores ratings for engines', () => {
    expect(resolveBotRating(preset('maia3'), 1600)).toBe(1600);
    expect(resolveBotRating(preset('maia3'), null)).toBe(1500);
    expect(() => resolveBotRating(preset('maia3'), 1650)).toThrow(/only supports/u);
    expect(resolveBotRating(preset('koivisto'), 1234)).toBe(0);
  });

  it('labels seats with the rating only when there is a ladder', () => {
    expect(botDisplayName(preset('maia3'), 1600)).toBe('Maia-3 1600');
    expect(botDisplayName(preset('4ku'), 0)).toBe('4ku 5.1');
  });

  it('builds the right go command per budget', () => {
    expect(goTokens(preset('koivisto').search, null)).toEqual(['movetime', '500']);
    expect(goTokens(preset('maia3').search, null)).toEqual(['nodes', '1']);
    expect(goTokens(preset('lc0').search, null)).toEqual(['movetime', '5000']);
    expect(goTokens(preset('4ku').search, { whiteMs: 5_000, blackMs: 4_000 })).toEqual([
      'wtime',
      '5000',
      'btime',
      '4000'
    ]);
  });

  it('gives clock-managed engines the remaining time and increment', () => {
    expect(
      goTokens(preset('stockfish').search, {
        whiteMs: 60_000,
        blackMs: 45_000,
        incrementMs: 2_000,
        turn: 'white'
      })
    ).toEqual([
      'wtime',
      '60000',
      'btime',
      '45000',
      'winc',
      '2000',
      'binc',
      '2000',
      'movetime',
      '2000'
    ]);

    // The per-move ceiling never spends the bank, even with a tiny clock.
    expect(
      goTokens(preset('stockfish').search, {
        whiteMs: 800,
        blackMs: 60_000,
        turn: 'white'
      })
    ).toEqual(['wtime', '800', 'btime', '60000', 'movetime', '700']);

    // Without a turn, the smaller clock is the safe ceiling.
    expect(goTokens(preset('lc0').search, { whiteMs: 4_000, blackMs: 60_000 })).toEqual([
      'wtime',
      '4000',
      'btime',
      '60000',
      'movetime',
      '3900'
    ]);
  });

  it('applies the documented Stockfish settings from the host and time control', () => {
    expect(botHashMb('bullet')).toBe(64);
    expect(botHashMb('blitz')).toBe(192);
    expect(botHashMb('rapid')).toBe(256);
    expect(botHashMb(null)).toBe(128);

    const stockfish = preset('stockfish');
    const options = botTuningOptions(stockfish, {
      category: 'blitz',
      label: '3 + 2',
      baseMs: 180_000,
      incrementMs: 2_000
    });
    expect(options.Hash).toBe('192');
    expect(Number(options.Threads)).toBeGreaterThanOrEqual(1);
    expect(Number(options.Threads)).toBeLessThanOrEqual(8);
    expect(stockfish.uciOptions?.['Move Overhead']).toBe('50');

    // Engines without documented tunables keep their own settings.
    expect(botTuningOptions(preset('maia3'), null)).toEqual({});
    expect(botTuningOptions(preset('lc0'), null)).toEqual({});
    expect(botTuningOptions(preset('4ku'), null)).toEqual({});
  });

  it('offers full-strength Leela builds for Windows, macOS, and Linux', () => {
    const lc0 = preset('lc0');
    const noGpu = { nvidia: false };
    const gpu = { nvidia: true };

    expect(lc0.kind).toBe('binary');
    expect(lc0.name).toBe('Leela Chess Zero');
    expect(variantsFor(lc0, 'win32')).toHaveLength(2);

    const windowsGpu = selectBotVariant(lc0, 'win32', gpu);
    expect(windowsGpu?.requiresNvidia).toBe(true);
    expect(windowsGpu?.executable).toContain('cuda12');
    expect(windowsGpu?.args).toContain('--backend=cuda');
    expect(windowsGpu?.search).toEqual({ kind: 'movetime', movetimeMs: 5_000 });

    const windowsCpu = selectBotVariant(lc0, 'win32', noGpu);
    expect(windowsCpu?.executable).toContain('cpu-dnnl');
    expect(windowsCpu?.requiresNvidia).toBeUndefined();

    const macos = selectBotVariant(lc0, 'darwin', noGpu);
    expect(macos?.executable).toBe('lc0-v0.32.0-macos_12.6.1');
    expect(macos?.backends?.[0]).toBe('metal');

    const linux = selectBotVariant(lc0, 'linux', noGpu);
    expect(linux?.external).toBe(true);
    expect(linux?.executable).toBe('lc0');

    expect(usableVariantsFor(lc0, 'win32', gpu).map((variant) => variant.executable)).toEqual([
      'lc0-v0.32.1-windows-gpu-nvidia-cuda12/lc0.exe',
      'lc0-v0.32.1-windows-cpu-dnnl/lc0.exe'
    ]);
    expect(usableVariantsFor(lc0, 'win32', noGpu).map((variant) => variant.executable)).toEqual([
      'lc0-v0.32.1-windows-cpu-dnnl/lc0.exe'
    ]);

    const network = windowsCpu?.assets.find((asset) => asset.file.startsWith('BT4-'));
    expect(network).toMatchObject({ bytes: 382_645_315 });
    expect(network?.sha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(searchFor(lc0, 'win32', noGpu)).toEqual({ kind: 'movetime', movetimeMs: 5_000 });
  });

  it('picks the first backend the binary reports', () => {
    const help = [
      '  -b,  --backend=CHOICE',
      '               [UCI: Backend  DEFAULT: blas  VALUES: blas,eigen,metal,cuda]',
      ''
    ].join('\n');
    expect(pickBackend(help, ['metal', 'blas'])).toBe('metal');
    expect(pickBackend(help, ['cuda', 'hip'])).toBe('cuda');
    expect(pickBackend(help, ['hip'])).toBeNull();
    expect(pickBackend('no backend list here', ['blas'])).toBeNull();
  });

  it('publishes Linux builds for 4ku and Koivisto and skips their missing macOS builds', () => {
    expect(variantsFor(preset('4ku'), 'win32')).toHaveLength(1);
    expect(variantsFor(preset('4ku'), 'linux')).toHaveLength(1);
    expect(variantsFor(preset('4ku'), 'darwin')).toHaveLength(0);
    expect(variantsFor(preset('koivisto'), 'linux')).toHaveLength(1);
    expect(selectBotVariant(preset('4ku'), 'darwin', { nvidia: false })).toBeNull();
  });

  it('pins the top-tier NNUE engines for every platform they publish', () => {
    const noGpu = { nvidia: false };

    const reckless = preset('reckless');
    expect(reckless.kind).toBe('binary');
    expect(reckless.license).toBe('AGPL-3.0');
    expect(reckless.assets).toEqual([]);
    expect(selectBotVariant(reckless, 'win32', noGpu)?.executable).toBe(
      'reckless-windows-avx2.exe'
    );
    expect(selectBotVariant(reckless, 'linux', noGpu)?.executable).toBe('reckless-linux-avx2');
    expect(selectBotVariant(reckless, 'darwin', noGpu)?.executable).toBe('reckless-macos');

    const plenty = preset('plentychess');
    expect(plenty.license).toBe('GPL-3.0');
    expect(selectBotVariant(plenty, 'win32', noGpu)?.assets[0]?.bytes).toBe(53_943_296);
    expect(selectBotVariant(plenty, 'linux', noGpu)?.executable).toBe(
      'PlentyChess-8.0.0-linux-avx2'
    );
    expect(selectBotVariant(plenty, 'darwin', noGpu)?.executable).toBe(
      'PlentyChess-8.0.0-macos-neon'
    );

    const pawnocchio = preset('pawnocchio');
    expect(pawnocchio.license).toBe('GPL-3.0');
    expect(selectBotVariant(pawnocchio, 'linux', noGpu)?.executable).toBe(
      'pawnocchio-2.0.1-linux-x86_64_v3'
    );
    expect(selectBotVariant(pawnocchio, 'darwin', noGpu)?.executable).toBe(
      'pawnocchio-2.0.1-macos-aarch64-apple_m1'
    );

    // Integral publishes Windows executables only, so it is not offered elsewhere.
    expect(variantsFor(preset('integral'), 'win32')).toHaveLength(1);
    expect(variantsFor(preset('integral'), 'linux')).toHaveLength(0);
    expect(variantsFor(preset('integral'), 'darwin')).toHaveLength(0);
    expect(isPresetSupported(preset('integral'), 'win32')).toBe(true);
    expect(isPresetSupported(preset('integral'), 'linux')).toBe(false);
  });

  it('gives the pinned NNUE engines the clock budget and the documented tunables', () => {
    for (const id of ['reckless', 'plentychess', 'pawnocchio', 'integral']) {
      const engine = preset(id);
      expect(engine.search).toEqual({ kind: 'movetime', movetimeMs: 2_000, untimedMs: 500 });
      expect(goTokens(engine.search, null)).toEqual(['movetime', '500']);
      expect(engine.tuning).toEqual({ threads: true, hash: true });
      expect(engine.bookPlies).toBe(8);
      const tuning = botTuningOptions(engine, null);
      expect(tuning.Hash).toBe('128');
      expect(Number(tuning.Threads)).toBeGreaterThanOrEqual(1);
      expect(Number(tuning.Threads)).toBeLessThanOrEqual(8);
    }
  });

  it('pins every downloaded asset by byte size and SHA-256', () => {
    for (const entry of BOT_PRESETS) {
      const assets = [
        ...entry.assets,
        ...(entry.variants ?? []).flatMap((variant) => variant.assets)
      ];
      for (const asset of assets) {
        expect(asset.bytes).toBeGreaterThan(0);
        expect(asset.sha256).toMatch(/^[a-f0-9]{64}$/u);
        expect(asset.url).toMatch(/^https:\/\//u);
      }
    }
  });

  it('has a unique id for every preset', () => {
    const ids = BOT_PRESETS.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

function digestOf(bytes: Readonly<Buffer>): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function cachedVariant(bytes: number, sha256: string): BotVariant {
  return {
    platforms: ['linux'],
    executable: 'model.onnx',
    search: { kind: 'nodes', nodes: 1 },
    assets: [{ file: 'model.onnx', url: 'https://example.test/model.onnx', bytes, sha256 }]
  };
}

describe('bot cache', { tags: ['integration'] }, () => {
  it('trusts a cached asset only when its size and digest match the manifest', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-bot-cache-'));
    try {
      const root = botCacheDir(dir);
      mkdirSync(root, { recursive: true });
      const payload = Buffer.from('bot model weights');
      writeFileSync(path.join(root, 'model.onnx'), payload);
      writeFileSync(
        path.join(root, 'install.json'),
        JSON.stringify({ assets: { 'model.onnx': digestOf(payload) }, extracted: {} })
      );

      expect(variantInstalled(cachedVariant(payload.length, digestOf(payload)), dir)).toBe(true);
      // A byte count the manifest never recorded leaves the variant uninstalled.
      expect(variantInstalled(cachedVariant(payload.length + 1, digestOf(payload)), dir)).toBe(
        false
      );
      // So does a digest the manifest never recorded.
      expect(variantInstalled(cachedVariant(payload.length, 'f'.repeat(64)), dir)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves a command through PATH and reports a missing one', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-bot-path-'));
    const inherited = process.env.PATH;
    try {
      writeFileSync(path.join(dir, 'probe.bin'), '');
      process.env.PATH = `${dir}${path.delimiter}${inherited ?? ''}`;

      expect(findOnPath('probe.bin')).toBe(path.join(dir, 'probe.bin'));
      expect(findOnPath('missing-probe.bin')).toBeNull();
    } finally {
      if (inherited === undefined) delete process.env.PATH;
      else process.env.PATH = inherited;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('seeded randomness', { tags: ['unit'] }, () => {
  it('repeats exactly for a seed and differs across seeds', () => {
    const first = seededRandom(42);
    const second = seededRandom(42);
    const third = seededRandom(43);
    const left = [first(), first(), first()];
    const right = [second(), second(), second()];
    expect(left).toEqual(right);
    expect(third()).not.toBe(left[0]);
  });

  it('stays inside [0, 1)', () => {
    const random = seededRandom(7);
    for (let index = 0; index < 100; index += 1) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('policy sampling', { tags: ['unit'] }, () => {
  it('samples by weight and rejects empty or zero-mass policies', () => {
    const moves = new Map([
      ['e2e4', 0.5],
      ['d2d4', 0.25],
      ['c2c4', 0.25]
    ]);
    expect(samplePolicy(moves, () => 0)).toBe('e2e4');
    expect(samplePolicy(moves, () => 0.99)).toBe('c2c4');
    expect(samplePolicy(new Map(), () => 0.5)).toBeNull();
    expect(samplePolicy(new Map([['a2a3', 0]]), () => 0.5)).toBeNull();
  });

  it('is deterministic for a seed', () => {
    const moves = new Map([
      ['e2e4', 0.4],
      ['d2d4', 0.35],
      ['g1f3', 0.25]
    ]);
    const first = samplePolicy(moves, seededRandom(7));
    const second = samplePolicy(moves, seededRandom(7));
    expect(first).toBe(second);
  });
});

describe('bot seats', { tags: ['unit'] }, () => {
  it('seats a bot with a public label and a private seed', () => {
    const { store, gameId } = seatedGame();
    const game = store.getPublic(gameId);
    expect(game.seats.black.kind).toBe('bot');
    expect(game.seats.black.name).toBe('Maia-3 1500');
    expect(game.seats.black.bot).toEqual({ presetId: 'maia3', rating: 1500 });
    expect('seed' in (game.seats.black.bot ?? {})).toBe(false);
    store.dispose();
  });

  it('moves for the bot without a token, and only on its turn', () => {
    const { store, gameId, token } = seatedGame();

    expect(() => store.moveAsBot(gameId, 'black', 'e5')).toThrow(/turn/u);
    expect(() => store.moveAsBot(gameId, 'white', 'd4')).toThrow(/not a bot/u);
    expect(() => store.move(gameId, 'e4')).toThrow(/seat token/u);

    store.move(gameId, 'e4', token);
    store.moveAsBot(gameId, 'black', 'e5');
    expect(store.getPublic(gameId).moves.map((move) => move.san)).toEqual(['e4', 'e5']);
    expect(() => store.moveAsBot(gameId, 'black', 'Nc6')).toThrow(/turn/u);
    store.dispose();
  });

  it('refuses to seat a bot in a claimed seat', () => {
    const { store, gameId } = seatedGame();
    expect(() =>
      store.fillBotSeat(gameId, 'white', {
        presetId: '4ku',
        rating: 0,
        seed: 1,
        name: '4ku 5.1'
      })
    ).toThrow(/already claimed/u);
    store.dispose();
  });

  it('round-trips the bot seat through a snapshot', () => {
    const { store, gameId, token } = seatedGame();
    store.move(gameId, 'e4', token);
    store.moveAsBot(gameId, 'black', 'c5');
    const snapshot = store.get(gameId).toSnapshot();
    const parsed = parseSnapshot(JSON.parse(JSON.stringify(snapshot)) as unknown);
    expect(parsed?.seats.black.bot).toEqual({ presetId: 'maia3', rating: 1500, seed: 123 });
    store.dispose();
  });

  it('drops a saved seat whose bot info is malformed', () => {
    const { store, gameId } = seatedGame();
    const snapshot = store.get(gameId).toSnapshot();
    const json = JSON.parse(JSON.stringify(snapshot)) as Record<string, unknown>;
    const seats = json.seats as Record<string, Record<string, unknown>>;
    seats.black = { ...seats.black, bot: { presetId: 'maia3', rating: 1500 } };
    expect(parseSnapshot(json)).toBeNull();
    store.dispose();
  });
});

describe('bot seat validation', { tags: ['unit'] }, () => {
  const installed = { installed: () => true };

  it('names a seatable bot from its preset and rating', () => {
    expect(resolveBotSeat(installed, { presetId: 'maia3', rating: 1700 })).toEqual({
      presetId: 'maia3',
      rating: 1700,
      name: 'Maia-3 1700'
    });
    expect(resolveBotSeat(installed, { presetId: '4ku' })).toEqual({
      presetId: '4ku',
      rating: 0,
      name: '4ku 5.1'
    });
  });

  it('rejects an unknown preset, a missing build, an off-ladder rating, and a disabled server', () => {
    expect(() => resolveBotSeat(installed, { presetId: 'nope' })).toThrow(/unknown bot "nope"/iu);
    expect(() => resolveBotSeat({ installed: () => false }, { presetId: 'maia3' })).toThrow(
      /is not installed/iu
    );
    expect(() => resolveBotSeat(installed, { presetId: 'maia3', rating: 1701 })).toThrow(
      /only supports these ratings/iu
    );
    expect(() => resolveBotSeat(null, { presetId: 'maia3' })).toThrow(/bots are disabled/iu);
  });
});

describe('bot driver', { tags: ['unit'] }, () => {
  it('answers a human move and stops when the game ends', async () => {
    const store = new GameStore({ autoTick: false });
    const created = store.create({ as: 'white', name: 'Human', kind: 'human' });
    store.fillBotSeat(created.game.id, 'black', {
      presetId: 'maia3',
      rating: 1500,
      seed: 9,
      name: 'Maia-3 1500'
    });
    if (!created.token) throw new Error('Expected a seat token.');

    const calls: string[] = [];
    const driver = new BotDriver({
      store,
      dataDir: 'unused',
      log: () => {},
      book: null,
      thinkDelayMs: () => 0,
      createSession: () =>
        Promise.resolve(
          fakeSession('e5', (fen) => {
            calls.push(fen);
          })
        )
    });
    driver.start();

    store.move(created.game.id, 'e4', created.token);
    await until(() => store.get(created.game.id).moveCount === 2);

    expect(store.getPublic(created.game.id).moves.map((move) => move.san)).toEqual(['e4', 'e5']);
    expect(calls).toHaveLength(1);

    store.resign(created.game.id, created.token);
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(store.get(created.game.id).moveCount).toBe(2);

    await driver.dispose();
    store.dispose();
  });

  it('does nothing when a human is on move', async () => {
    const store = new GameStore({ autoTick: false });
    const created = store.create({ as: 'white', name: 'Human', kind: 'human' });
    store.fillBotSeat(created.game.id, 'black', {
      presetId: '4ku',
      rating: 0,
      seed: 3,
      name: '4ku 5.1'
    });

    const calls: string[] = [];
    const driver = new BotDriver({
      store,
      dataDir: 'unused',
      log: () => {},
      book: null,
      thinkDelayMs: () => 0,
      createSession: () =>
        Promise.resolve(
          fakeSession('e5', (fen) => {
            calls.push(fen);
          })
        )
    });
    driver.start();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });

    expect(calls).toHaveLength(0);
    expect(store.get(created.game.id).moveCount).toBe(0);

    await driver.dispose();
    store.dispose();
  });

  it('waits for the open seat to be claimed before moving', async () => {
    const store = new GameStore({ autoTick: false });
    // The LLM-vs-bot shape: a bot seat opposite an open seat the agent joins.
    const created = store.create({ as: 'none', name: 'Spectator', kind: 'human' });
    store.fillBotSeat(created.game.id, 'white', {
      presetId: 'maia3',
      rating: 1700,
      seed: 5,
      name: 'Maia-3 1700'
    });

    const driver = new BotDriver({
      store,
      dataDir: 'unused',
      log: () => {},
      book: null,
      thinkDelayMs: () => 0,
      createSession: () => Promise.resolve(fakeSession('e4', () => {}))
    });
    driver.start();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(store.get(created.game.id).moveCount).toBe(0);

    store.join(created.game.id, 'black', 'Cline', 'llm');
    await until(() => store.get(created.game.id).moveCount === 1);
    expect(store.getPublic(created.game.id).moves.map((move) => move.san)).toEqual(['e4']);

    await driver.dispose();
    store.dispose();
  });

  it('plays both seats of a bot-vs-bot game with one engine per seat', async () => {
    const store = new GameStore({ autoTick: false });
    const created = store.create({ as: 'none', name: 'Spectator', kind: 'human' });
    store.fillBotSeat(created.game.id, 'white', {
      presetId: 'maia3',
      rating: 1200,
      seed: 11,
      name: 'Maia-3 1200'
    });
    store.fillBotSeat(created.game.id, 'black', {
      presetId: 'maia3',
      rating: 1800,
      seed: 22,
      name: 'Maia-3 1800'
    });

    const ratings: number[] = [];
    const driver = new BotDriver({
      store,
      dataDir: 'unused',
      log: () => {},
      book: null,
      thinkDelayMs: () => 0,
      createSession: (_preset, rating) => {
        ratings.push(rating);
        // White opens 1.e4, Black answers 1...e5. If both seats shared one
        // session, the second move would reuse White's answer and fail.
        return Promise.resolve(fakeSession(rating === 1200 ? 'e4' : 'e5', () => {}));
      }
    });
    driver.start();

    await until(() => store.get(created.game.id).moveCount === 2);
    expect(store.getPublic(created.game.id).moves.map((move) => move.san)).toEqual(['e4', 'e5']);
    expect(ratings.toSorted((left, right) => left - right)).toEqual([1200, 1800]);

    await driver.dispose();
    store.dispose();
  });
});

describe('bot driver context', { tags: ['unit'] }, () => {
  it('passes the board history and ply to the session', async () => {
    const store = new GameStore({ autoTick: false });
    const created = store.create({ as: 'white', name: 'Human', kind: 'human' });
    store.fillBotSeat(created.game.id, 'black', {
      presetId: 'maia3',
      rating: 1500,
      seed: 2,
      name: 'Maia-3 1500'
    });
    if (!created.token) throw new Error('Expected a seat token.');

    const contexts: Array<Readonly<BotMoveContext> | undefined> = [];
    const driver = new BotDriver({
      store,
      dataDir: 'unused',
      log: () => {},
      book: null,
      thinkDelayMs: () => 0,
      createSession: () =>
        Promise.resolve(
          queuedSession(['e5', 'Nc6', 'Nf6'], (_fen, context) => {
            contexts.push(context);
          })
        )
    });
    driver.start();

    const line: ReadonlyArray<readonly [string, number]> = [
      ['e4', 2],
      ['Nf3', 4],
      ['Bb5', 6]
    ];
    for (const [move, plies] of line) {
      store.move(created.game.id, move, created.token);
      // oxlint-disable-next-line no-await-in-loop -- moves are played in order
      await until(() => store.get(created.game.id).moveCount === plies);
    }

    expect(contexts).toHaveLength(3);
    expect(contexts[0]?.ply).toBe(1);
    expect(contexts[0]?.history).toHaveLength(0);
    expect(contexts[2]?.ply).toBe(5);
    expect(contexts[2]?.history).toHaveLength(4);

    await driver.dispose();
    store.dispose();
  });

  it('takes a book move without starting an engine', async () => {
    const store = new GameStore({ autoTick: false });
    const created = store.create({ as: 'black', name: 'Human', kind: 'human' });
    store.fillBotSeat(created.game.id, 'white', {
      presetId: '4ku',
      rating: 0,
      seed: 3,
      name: '4ku 5.1'
    });

    const afterE4 = new Chess();
    afterE4.move('e4');
    const key = normalizeFen(afterE4.fen());
    if (!key) throw new Error('Expected a usable FEN.');

    let sessions = 0;
    const driver = new BotDriver({
      store,
      dataDir: 'unused',
      log: () => {},
      book: new Map<string, null>([[key, null]]),
      thinkDelayMs: () => 0,
      createSession: () => {
        sessions += 1;
        return Promise.resolve(fakeSession('e4', () => {}));
      }
    });
    driver.start();
    await until(() => store.get(created.game.id).moveCount === 1);

    expect(store.getPublic(created.game.id).moves[0]?.san).toBe('e4');
    expect(sessions).toBe(0);

    await driver.dispose();
    store.dispose();
  });
});
