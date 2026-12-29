import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.js';
import { resolveDataDir } from '../src/shared/paths.js';
import {
  DEFAULT_PIECE_THEME_ID,
  PIECE_CODES,
  RUNTIME_PIECE_THEMES,
  basePieceThemeCatalog,
  canonicalPieceThemeId,
  isPieceThemeId,
  pieceThemeEntry,
  pieceThemeFamilies,
  type PieceThemeCatalogEntry,
  type RuntimePieceThemeDefinition
} from '../src/shared/pieceThemes.js';
import { GameStore } from '../src/store.js';
import { PieceThemeAssetService } from '../src/pieceThemes/service.js';

const createdDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-themes-'));
  createdDirs.push(dir);
  return dir;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';

type ReadonlyFetchInput = string | Readonly<URL> | Readonly<Request>;

function fetchUrl(input: ReadonlyFetchInput): string {
  return typeof input === 'string' ? input : 'url' in input ? input.url : input.toString();
}

function fakeFetch(input: ReadonlyFetchInput): Promise<Response> {
  return Promise.resolve(fetchUrl(input).endsWith('.svg') ? new Response(SVG) : new Response(PNG));
}

/** One shipped set, by id: the download tests narrow the catalog to this fixture. */
function shipped(id: string): RuntimePieceThemeDefinition {
  const theme = RUNTIME_PIECE_THEMES.find((candidate) => candidate.id === id);
  if (theme === undefined) throw new Error(`no shipped theme ${id}`);
  return theme;
}

/**
 * One set per asset shape — a Chess.com library slug, its cosmetic ids, the
 * trap-door folder, an explicit URL map, and one folder in each naming
 * convention — so the download tests cover every path without fetching all 376.
 */
const DOWNLOADED: readonly RuntimePieceThemeDefinition[] = [
  'chesscom-neo',
  'chesscom-dark',
  'chesscom-band-class',
  'chesscom-endgame-heroes',
  'chesscom-beast-games',
  'chesscom-neo_angle',
  'chessnut',
  'sharechess-alpha_ink',
  'pychess-atopdown',
  'kmar-livius',
  'jbkunst-chess24',
  'ansuz',
  'sahne'
].map((id) => shipped(id));

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('theme catalog', { tags: ['integration'] }, () => {
  it('carries one entry per imported set, each with its own id and name', () => {
    const themes = RUNTIME_PIECE_THEMES;
    expect(themes).toHaveLength(361);

    const ids = themes.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Names are what the picker shows, so no two sets may share one.
    const names = themes.map((theme) => theme.name);
    expect(new Set(names).size).toBe(names.length);

    expect(DEFAULT_PIECE_THEME_ID).toBe('chesscom-neo');
    expect(ids).toContain(DEFAULT_PIECE_THEME_ID);
    expect(isPieceThemeId(DEFAULT_PIECE_THEME_ID)).toBe(true);
    expect(basePieceThemeCatalog().themes.map((theme) => theme.id)).toEqual([
      DEFAULT_PIECE_THEME_ID
    ]);

    // The sets the catalog leaves out: chesscom-classic repeats Cburnett,
    // monarchy publishes .webp renders, disguised's files hold no art, and the
    // two ChessBase sets exist only inside userscript data URIs.
    for (const dropped of [
      'chesscom-classic',
      'lichess-monarchy',
      'lichess-disguised',
      'chessbase-greasyfork',
      'chessbase-fritz-userstyle'
    ]) {
      expect(ids).not.toContain(dropped);
    }
    // `chesskid` is the same art as `club`, so only one of the pair ships.
    expect(names).toContain('Club');
    expect(names).not.toContain('Chesskid');
    // Duplicate rows are folded onto one entry with mirrors, not repeated.
    for (const removed of [
      'default',
      'chesscom-alpha',
      'jbkunst-leipzig',
      'sharechess-caliente',
      'sharechess-cardinal',
      'sharechess-companion',
      'sharechess-dubrovny',
      'sharechess-fantasy',
      'sharechess-gioco',
      'sharechess-horsey',
      'sharechess-kosal',
      'sharechess-shapes',
      'sharechess-spatial',
      'sharechess-tagged',
      'pychess-alfonso',
      'pychess-alila',
      'pychess-libra',
      'pychess-magnetic',
      'pychess-pirat'
    ]) {
      expect(ids).not.toContain(removed);
    }
    expect(names).toContain('Alpha');
    expect(names).toContain('Leipzig');
    expect(names).toContain('Libra');
    expect(names).toContain('Magnetic');
    expect(names).not.toContain('Alpha (Lichess)');
    expect(names).not.toContain('Caliente (ShareChess)');
  });

  it('keeps mirrors as references for deduplicated themes', () => {
    const byId = new Map(RUNTIME_PIECE_THEMES.map((theme) => [theme.id, theme]));
    const mirrorIds = (id: string): string[] =>
      byId.get(id)?.mirrors?.map((mirror) => mirror.id) ?? [];
    expect(mirrorIds('lichess-alpha')).toEqual(['chesscom-alpha']);
    expect(mirrorIds('lichess-caliente')).toEqual(['sharechess-caliente']);
    expect(mirrorIds('lichess-leipzig')).toEqual(['jbkunst-leipzig']);
    expect(mirrorIds('sharechess-libra')).toEqual(['pychess-libra', 'sharechess-tagged']);
    expect(mirrorIds('sharechess-magnetic')).toEqual(['pychess-magnetic']);
    expect(mirrorIds('sharechess-alfonso-x')).toEqual(['pychess-alfonso']);
    expect(mirrorIds('sharechess-symmetric')).toEqual(['pychess-alila']);
    expect(mirrorIds('sharechess-pirat')).toEqual(['pychess-pirat']);
    const ids = new Set(RUNTIME_PIECE_THEMES.map((theme) => theme.id));
    for (const theme of RUNTIME_PIECE_THEMES) {
      for (const mirror of theme.mirrors ?? []) {
        expect(ids.has(mirror.id)).toBe(false);
      }
    }
    // Retired ids still resolve to the entry that carries their art.
    expect(canonicalPieceThemeId('default')).toBe('chesscom-neo');
    expect(canonicalPieceThemeId('pychess-libra')).toBe('sharechess-libra');
    expect(canonicalPieceThemeId('jbkunst-leipzig')).toBe('lichess-leipzig');
  });

  it('hangs every colour variant off a theme the catalog carries', () => {
    const variants = RUNTIME_PIECE_THEMES.filter((theme) => theme.variantOf !== undefined);
    expect(variants).toHaveLength(224);
    const ids = new Set(RUNTIME_PIECE_THEMES.map((theme) => theme.id));
    for (const variant of variants) {
      expect(ids.has(variant.variantOf ?? '')).toBe(true);
    }
    const variantOf = new Map(variants.map((variant) => [variant.id, variant.variantOf]));
    expect(variantOf.get('sharechess-anarchy_candy')).toBe('lichess-anarcandy');
    expect(variantOf.get('sharechess-alfonso-x_brown')).toBe('sharechess-alfonso-x');
    expect(variantOf.get('sharechess-symmetric_purple')).toBe('sharechess-symmetric');
    expect(variantOf.get('sharechess-regular_ink')).toBe('chesscom-modern');
    expect(variantOf.get('sharechess-maestro_pink')).toBe('chesscom-bases');
    expect(variantOf.get('sharechess-condal_halloween')).toBe('chesscom-condal');
    expect(variantOf.get('sharechess-utrecht_crimson')).toBe('sharechess-utrecht');
    expect(variantOf.get('kmar-meridian_shaded')).toBe('kmar-meridian');
    for (const variant of [
      'sharechess-icpieces_blue',
      'sharechess-icpieces_brown',
      'sharechess-icpieces_maroon'
    ]) {
      expect(variantOf.get(variant)).toBe('lichess-icpieces');
    }
    for (const variant of [
      'chesscom-neo_wood',
      'chesscom-neon',
      'chesscom-2ftt9',
      'chesscom-uf7ut',
      'chesscom-qz4f8',
      'chesscom-esonb',
      'chesscom-nly9k',
      'chesscom-ahyl1',
      'chesscom-tlwah',
      'chesscom-oss5o',
      'chesscom-rl8te',
      'chesscom-foml5',
      'chesscom-oplnf',
      'chesscom-uzhe8',
      'chesscom-go4fk',
      'chesscom-uc4sd',
      'chesscom-s29db',
      'chesscom-t9xbm',
      'chesscom-nojqd',
      'chesscom-rdm8q',
      'chesscom-4b7r9'
    ]) {
      expect(variantOf.get(variant)).toBe('chesscom-neo');
    }
    expect(variantOf.has('chesscom-739bu')).toBe(false);
    expect(variantOf.get('chesscom-c527p')).toBe('chesscom-739bu');
    // The picker groups on this, so a base must offer more than one colour.
    const bases = new Set(variants.map((theme) => theme.variantOf));
    for (const base of ['lichess-alpha', 'chesscom-cases', 'chesscom-condal', 'chesscom-maya']) {
      expect(bases.has(base)).toBe(true);
    }
    const families = pieceThemeFamilies(
      RUNTIME_PIECE_THEMES.map((theme) => pieceThemeEntry(theme))
    );
    const alpha = families.find((family) => family.base.id === 'lichess-alpha');
    expect(alpha?.variants.map((variant) => variant.name).toSorted()).toEqual([
      'Alpha Ink',
      'Alpha Mint',
      'Alpha Wood'
    ]);
    const neo = families.find((family) => family.base.id === 'chesscom-neo');
    expect(neo?.variants.map((variant) => variant.name)).toContain('Neo Wood');
    expect(neo?.variants.map((variant) => variant.name)).toContain('K-Pop');
    expect(neo?.variants.map((variant) => variant.name)).not.toContain('Halloween 2024');
    const halloween = families.find((family) => family.base.id === 'chesscom-739bu');
    expect(halloween?.variants.map((variant) => variant.name)).toEqual(['Halloween 2025']);
  });
});

describe('PieceThemeAssetService', { tags: ['integration'] }, () => {
  it('downloads the runtime sets once and exposes them in the catalog', async () => {
    const dir = tempDir();
    let requests = 0;
    const urls: string[] = [];
    const service = new PieceThemeAssetService({
      dataDir: dir,
      themes: DOWNLOADED,
      fetchImpl: (input) => {
        requests += 1;
        urls.push(fetchUrl(input));
        return fakeFetch(input);
      },
      log: () => {}
    });

    const before = service.catalog();
    expect(before.themes).toHaveLength(0);
    expect(before.status.phase).toBe('idle');

    await service.ensureAll();

    const after = service.catalog();
    expect(after.themes).toHaveLength(DOWNLOADED.length);
    expect(after.status.phase).toBe('ready');
    expect(after.status.ready).toBe(DOWNLOADED.length);
    expect(requests).toBe(DOWNLOADED.length * PIECE_CODES.length);

    // The CDN path segment is the render size in pixels; 300 is the largest it
    // serves, so the pieces must not silently fall back to the 150 px set.
    expect(urls).toContain('https://images.chesscomfiles.com/chess-themes/pieces/neo/300/wk.png');

    // Cosmetic sets are keyed by an opaque id on a separate host, never by name.
    expect(urls).toContain('https://assets-themes.chess.com/image/ca09k/300/wn.png');
    expect(urls).toContain('https://assets-themes.chess.com/image/zsao7/300/wn.png');
    // Beast Games resolves from its named `trap_door` theme folder.
    expect(urls).toContain('https://assets-themes.chess.com/image/pieces/trap_door/300/wk.png');
    expect(urls).toContain('https://assets-themes.chess.com/image/pieces/trap_door/300/wn.png');

    // Each host names its files its own way: Lichess `wK.svg`, ShareChess
    // `kw.svg` (piece then colour), PyChess `wk.svg` and ansuz `WhiteKing.svg`.
    expect(urls).toContain(
      'https://raw.githubusercontent.com/lichess-org/lila/master/public/piece/chessnut/wK.svg'
    );
    expect(urls).toContain(
      'https://raw.githubusercontent.com/sharechess/sharechess/main/public/pieces/alpha_ink/kw.svg'
    );
    expect(urls).toContain(
      'https://raw.githubusercontent.com/sharechess/sharechess/main/public/pieces/alpha_ink/bb.svg'
    );
    expect(urls).toContain(
      'https://raw.githubusercontent.com/pychess/pychess/master/pieces/atopdown/wk.svg'
    );
    expect(urls).toContain(
      'https://raw.githubusercontent.com/jbkunst/chessboardjs-themes/master/chesspieces/chess24/wK.png'
    );
    expect(urls).toContain(
      'https://raw.githubusercontent.com/kmar/chess_svg_piece_sets/main/livius/wk.svg'
    );
    expect(urls).toContain(
      'https://raw.githubusercontent.com/GaiusHalley/ansuz/main/pieces/WhiteKing.svg'
    );
    expect(urls).toContain(
      'https://raw.githubusercontent.com/BarioIsCoding/Sahne-Chess-Checkers-Pieces/main/chess/wk.svg'
    );

    const png = service.assetFile('chesscom-neo', 'wK.png');
    expect(png).not.toBeNull();
    expect(png && existsSync(png)).toBe(true);
    const svg = service.assetFile('chessnut', 'wK.svg');
    expect(svg).not.toBeNull();
    expect(svg && existsSync(svg)).toBe(true);
    const beastKnight = service.assetFile('chesscom-beast-games', 'wN.png');
    expect(beastKnight).not.toBeNull();
    expect(beastKnight && existsSync(beastKnight)).toBe(true);
    expect(service.assetFile('chesscom-neo', '../evil.png')).toBeNull();

    await service.ensureAll();
    expect(requests).toBe(DOWNLOADED.length * PIECE_CODES.length);
  });

  it('falls back to the smaller render when a set has no 300 px pieces', async () => {
    const urls: string[] = [];
    const service = new PieceThemeAssetService({
      dataDir: tempDir(),
      themes: [shipped('chesscom-dark'), shipped('chessnut')],
      fetchImpl: (input) => {
        const url = fetchUrl(input);
        urls.push(url);
        // `dark` really does stop at 150 px; every other set publishes 300.
        if (url.includes('/dark/300/')) {
          return Promise.resolve(new Response('missing', { status: 403 }));
        }
        return fakeFetch(input);
      },
      log: () => {}
    });

    await service.ensureAll();

    expect(urls).toContain('https://images.chesscomfiles.com/chess-themes/pieces/dark/150/wk.png');
    expect(service.assetFile('chesscom-dark', 'wK.png')).not.toBeNull();
    const catalog = service.catalog();
    expect(catalog.status.phase).toBe('ready');
    expect(catalog.status.ready).toBe(2);
  });

  it('falls back to the 150 px render when a cosmetic set answers 404', async () => {
    const urls: string[] = [];
    const service = new PieceThemeAssetService({
      dataDir: tempDir(),
      themes: [shipped('chesscom-band-class'), shipped('chessnut')],
      fetchImpl: (input) => {
        const url = fetchUrl(input);
        urls.push(url);
        // The cosmetic host publishes 150 and 300 only and misses with a 404,
        // where the board CDN uses a 403; both must walk down to 150. Only the
        // name-derived cosmetic set is mocked, so the other asset sources keep
        // their 300 px URLs.
        if (url.includes('assets-themes.chess.com/image/ca09k/300/')) {
          return Promise.resolve(new Response('missing', { status: 404 }));
        }
        return fakeFetch(input);
      },
      log: () => {}
    });

    await service.ensureAll();

    expect(urls).toContain('https://assets-themes.chess.com/image/ca09k/150/wn.png');
    // A permanent 404 is not retried, so each piece asks for 300 px exactly once.
    const tried300 = urls.filter((url) =>
      url.startsWith('https://assets-themes.chess.com/image/ca09k/300/')
    );
    expect(tried300).toHaveLength(PIECE_CODES.length);
    expect(service.assetFile('chesscom-band-class', 'wN.png')).not.toBeNull();
    expect(service.catalog().status.ready).toBe(2);
  });

  it('lets the event loop run while it checks cached sets', async () => {
    const dir = tempDir();
    const themes = [shipped('chesscom-neo'), shipped('chessnut')];
    const cache = new PieceThemeAssetService({
      dataDir: dir,
      themes,
      fetchImpl: (input) => fakeFetch(input)
    });
    await cache.ensureAll();

    // The cache is warm, so a second run only checks the files it already has.
    let requests = 0;
    const service = new PieceThemeAssetService({
      dataDir: dir,
      themes,
      fetchImpl: (input) => {
        requests += 1;
        return fakeFetch(input);
      }
    });
    let settled = false;
    const check = (async (): Promise<void> => {
      await service.ensureAll();
      settled = true;
    })();
    let settledBeforeTurn = true;
    await new Promise<void>((resolve) => {
      setImmediate(() => {
        settledBeforeTurn = settled;
        resolve();
      });
    });
    await check;

    // The startup sweep is thousands of file reads; it must not hold the loop.
    expect(settledBeforeTurn).toBe(false);
    expect(requests).toBe(0);
    expect(service.catalog().themes).toHaveLength(themes.length);
  });

  it('does nothing when downloads are disabled', async () => {
    let requests = 0;
    const service = new PieceThemeAssetService({
      dataDir: tempDir(),
      enabled: false,
      fetchImpl: (input) => {
        requests += 1;
        return fakeFetch(input);
      }
    });

    await service.ensureAll();
    const catalog = service.catalog();
    expect(catalog.themes).toHaveLength(0);
    expect(catalog.status.phase).toBe('disabled');
    expect(requests).toBe(0);
  });

  it('falls back to a mirror when the primary source fails', async () => {
    const urls: string[] = [];
    const service = new PieceThemeAssetService({
      dataDir: tempDir(),
      themes: [shipped('lichess-caliente')],
      fetchImpl: (input) => {
        const url = fetchUrl(input);
        urls.push(url);
        if (url.includes('lichess-org/lila')) {
          return Promise.resolve(new Response('missing', { status: 500 }));
        }
        return fakeFetch(input);
      },
      log: () => {}
    });

    await service.ensureAll();

    expect(urls).toContain(
      'https://raw.githubusercontent.com/sharechess/sharechess/main/public/pieces/caliente/kw.svg'
    );
    expect(service.assetFile('lichess-caliente', 'wK.svg')).not.toBeNull();
    expect(service.catalog().status.ready).toBe(1);
  });
});

/** Each supported platform with a home directory its resolver would see. */
const PLATFORM_HOMES: readonly (readonly [string, NodeJS.Platform, string])[] = [
  ['Windows', 'win32', 'C:\\Users\\alice'],
  ['macOS', 'darwin', '/Users/alice'],
  ['Linux', 'linux', '/home/alice']
];

/**
 * The directory each platform resolves to, taken from `resolveDataDir` so the
 * layouts under test cannot drift from the production code. The tail is rebuilt
 * with the host's separators, which lets a Windows or macOS layout be created
 * and served on any runner.
 */
function platformDataDirs(): readonly (readonly [string, readonly string[]])[] {
  return PLATFORM_HOMES.map(([label, platform, homedir]): readonly [string, readonly string[]] => {
    const flavor = platform === 'win32' ? path.win32 : path.posix;
    const resolved = resolveDataDir({ platform, homedir, env: {} });
    const segments = flavor.relative(homedir, resolved).split(flavor.sep);
    return [label, segments];
  });
}

/**
 * Every layout the data directory takes on a supported platform, plus a hidden
 * override: `CHESS_MCP_DATA_DIR` and `XDG_DATA_HOME` can put one on any platform,
 * and `send` refuses dot-prefixed segments unless told otherwise. All of these
 * run on every host, so a Windows runner covers the Linux layout and vice versa.
 */
const DATA_DIR_SHAPES: readonly (readonly [string, readonly string[]])[] = [
  ...platformDataDirs(),
  ['hidden override', ['.config', 'chess-mcp']]
];

/** Serve the theme app over HTTP from `dataDir`, then run `check` against it. */
async function withThemeServer(
  dataDir: string,
  check: (base: string) => Promise<void>
): Promise<void> {
  const service = new PieceThemeAssetService({
    dataDir,
    themes: DOWNLOADED,
    fetchImpl: (input) => fakeFetch(input)
  });
  await service.ensureAll();

  const { app, mcpHandler } = createApp(new GameStore(), { pieceThemes: service });
  const server = createServer((req, res) => {
    app(req, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;

  try {
    await check(`http://127.0.0.1:${port}`);
  } finally {
    await mcpHandler.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }
}

describe('theme asset route', { tags: ['integration'] }, () => {
  for (const [platform, segments] of DATA_DIR_SHAPES) {
    it(`serves runtime assets from a ${platform} data directory`, async () => {
      await withThemeServer(path.join(tempDir(), ...segments), async (base) => {
        const catalog = (await (await fetch(`${base}/api/piece-themes`)).json()) as {
          themes: unknown[];
        };
        expect(catalog.themes).toHaveLength(DOWNLOADED.length);

        const asset = await fetch(`${base}/piece-theme-assets/chesscom-neo/wK.png`);
        expect(asset.status).toBe(200);
        expect(asset.headers.get('content-type')).toContain('image/png');
        expect((await asset.arrayBuffer()).byteLength).toBe(PNG.length);

        const svg = await fetch(`${base}/piece-theme-assets/chessnut/wK.svg`);
        expect(svg.status).toBe(200);
        expect(svg.headers.get('content-type')).toContain('image/svg+xml');
        expect(await svg.text()).toContain('<svg');

        // A request still cannot name a file outside the theme's own directory.
        const missing = await fetch(`${base}/piece-theme-assets/chesscom-neo/../../evil.png`);
        expect(missing.status).toBe(404);
      });
    });
  }

  it('answers 404 for a theme that is not installed', async () => {
    // Downloads disabled, so no theme files exist on disk.
    const service = new PieceThemeAssetService({
      dataDir: path.join(tempDir(), '.local', 'share', 'chess-mcp'),
      enabled: false
    });
    const { app, mcpHandler } = createApp(new GameStore(), { pieceThemes: service });
    const server = createServer((req, res) => {
      app(req, res);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      expect((await fetch(`${base}/piece-theme-assets/chesscom-neo/wK.png`)).status).toBe(404);
      expect((await fetch(`${base}/piece-theme-assets/not-a-theme/wK.png`)).status).toBe(404);
    } finally {
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  });
});

function catalogEntry(id: string, variantOf?: string): PieceThemeCatalogEntry {
  return {
    id,
    name: id,
    author: 'author',
    license: 'license',
    licenseUrl: 'licenseUrl',
    source: 'source',
    sourceUrl: 'sourceUrl',
    kind: 'local',
    baseUrl: `/piece-theme-assets/${id}`,
    extension: 'svg',
    ...(variantOf === undefined ? {} : { variantOf })
  };
}

describe('pieceThemeFamilies', { tags: ['integration'] }, () => {
  it('groups a colour variant with its base and stands an orphan alone', () => {
    const families = pieceThemeFamilies([
      catalogEntry('alpha'),
      catalogEntry('alpha_ink', 'alpha'),
      catalogEntry('orphan', 'missing')
    ]);
    expect(families.map((family) => family.base.id)).toEqual(['alpha', 'orphan']);
    expect(families[0]?.variants.map((variant) => variant.id)).toEqual(['alpha_ink']);
    expect(families[1]?.variants).toEqual([]);
  });

  it('folds a recolour of a recolour into the set the chain ends at', () => {
    const families = pieceThemeFamilies([
      catalogEntry('base'),
      catalogEntry('border', 'base'),
      catalogEntry('border_coral', 'border')
    ]);
    expect(families.map((family) => family.base.id)).toEqual(['base']);
    expect(families[0]?.variants.map((variant) => variant.id)).toEqual(['border', 'border_coral']);
  });

  it('folds the ShareChess recolours into the families they recolour', () => {
    const catalog = RUNTIME_PIECE_THEMES.map((theme) => pieceThemeEntry(theme));
    const families = pieceThemeFamilies(catalog);
    // Every variant lands in exactly one family, so the tile count is the base count.
    const variants = families.reduce((total, family) => total + family.variants.length, 0);
    expect(variants).toBe(224);
    expect(families).toHaveLength(catalog.length - variants);
    const counts = new Map(families.map((family) => [family.base.id, family.variants.length]));
    expect(counts.get('lichess-alpha')).toBe(3);
    expect(counts.get('chesscom-cases')).toBe(3);
    expect(counts.get('chesscom-maya')).toBe(3);
    // Condal Hallowe'en hangs off Condal beside the three ShareChess recolours.
    expect(counts.get('chesscom-condal')).toBe(4);
    expect(counts.get('lichess-icpieces')).toBe(3);
    expect(counts.get('kmar-meridian')).toBe(1);
    expect(counts.get('chesscom-739bu')).toBe(1);
    // Pirouetti Border is a design of its own, with three colours under it, and
    // the rest of the ShareChess Pirouetti set hangs off Lichess's.
    const pirouetti = families.find((entry) => entry.base.id === 'lichess-pirouetti');
    expect(pirouetti?.variants.map((variant) => variant.name)).toContain('Pirouetti Dream');
    const border = families.find((entry) => entry.base.id === 'sharechess-pirouetti_border');
    expect(border?.variants.map((variant) => variant.name)).toContain('Pirouetti Border Coral');
    expect(families).toHaveLength(137);
    expect(catalog).toHaveLength(361);
  });
});
