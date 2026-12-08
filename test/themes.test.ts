import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.js';
import { resolveDataDir } from '../src/shared/paths.js';
import {
  BUILTIN_THEME,
  LOCAL_THEMES,
  OPEN_THEMES,
  PIECE_CODES,
  RUNTIME_THEMES
} from '../src/shared/themes.js';
import { GameStore } from '../src/store.js';
import { ThemeAssetService } from '../src/themes/service.js';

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

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('theme catalog', () => {
  it('has unique ids and the expected sets', () => {
    const ids = [BUILTIN_THEME, ...OPEN_THEMES, ...LOCAL_THEMES].map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(OPEN_THEMES).toHaveLength(10);
    expect(LOCAL_THEMES).toHaveLength(41);
    expect(LOCAL_THEMES.some((theme) => theme.name === 'Classic')).toBe(false);
    expect(LOCAL_THEMES.some((theme) => theme.name === 'Icy Sea')).toBe(false);
    expect(LOCAL_THEMES.some((theme) => theme.name === 'Neo Angle')).toBe(true);
    expect(RUNTIME_THEMES).toHaveLength(51);
    expect(PIECE_CODES).toHaveLength(12);
  });
});

describe('ThemeAssetService', () => {
  it('downloads the runtime sets once and exposes them in the catalog', async () => {
    const dir = tempDir();
    let requests = 0;
    const urls: string[] = [];
    const service = new ThemeAssetService({
      dataDir: dir,
      fetchImpl: (input) => {
        requests += 1;
        urls.push(fetchUrl(input));
        return fakeFetch(input);
      },
      log: () => {}
    });

    const before = service.catalog();
    expect(before.themes).toHaveLength(1);
    expect(before.status.phase).toBe('idle');

    await service.ensureAll();

    const after = service.catalog();
    expect(after.themes).toHaveLength(52);
    expect(after.status.phase).toBe('ready');
    expect(after.status.ready).toBe(RUNTIME_THEMES.length);
    expect(requests).toBe(RUNTIME_THEMES.length * PIECE_CODES.length);

    // The CDN path segment is the render size in pixels; 300 is the largest it
    // serves, so the pieces must not silently fall back to the 150 px set.
    expect(urls).toContain('https://images.chesscomfiles.com/chess-themes/pieces/neo/300/wk.png');

    const png = service.assetFile('chesscom-neo', 'wK.png');
    expect(png).not.toBeNull();
    expect(png && existsSync(png)).toBe(true);
    const svg = service.assetFile('chessnut', 'wK.svg');
    expect(svg).not.toBeNull();
    expect(svg && existsSync(svg)).toBe(true);
    expect(service.assetFile('chesscom-neo', '../evil.png')).toBeNull();

    await service.ensureAll();
    expect(requests).toBe(RUNTIME_THEMES.length * PIECE_CODES.length);
  });

  it('falls back to the smaller render when a set has no 300 px pieces', async () => {
    const urls: string[] = [];
    const service = new ThemeAssetService({
      dataDir: tempDir(),
      fetchImpl: (input) => {
        const url = fetchUrl(input);
        urls.push(url);
        // `chesskid` really does stop at 150 px; every other set publishes 300.
        if (url.includes('/chesskid/300/')) {
          return Promise.resolve(new Response('missing', { status: 403 }));
        }
        return fakeFetch(input);
      },
      log: () => {}
    });

    await service.ensureAll();

    expect(urls).toContain(
      'https://images.chesscomfiles.com/chess-themes/pieces/chesskid/150/wk.png'
    );
    expect(service.assetFile('chesscom-chesskid', 'wK.png')).not.toBeNull();
    const catalog = service.catalog();
    expect(catalog.status.phase).toBe('ready');
    expect(catalog.status.ready).toBe(RUNTIME_THEMES.length);
  });

  it('does nothing when downloads are disabled', async () => {
    let requests = 0;
    const service = new ThemeAssetService({
      dataDir: tempDir(),
      enabled: false,
      fetchImpl: (input) => {
        requests += 1;
        return fakeFetch(input);
      }
    });

    await service.ensureAll();
    const catalog = service.catalog();
    expect(catalog.themes).toHaveLength(1);
    expect(catalog.status.phase).toBe('disabled');
    expect(requests).toBe(0);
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
  return PLATFORM_HOMES.map(
    ([label, platform, homedir]): readonly [string, readonly string[]] => {
      const flavor = platform === 'win32' ? path.win32 : path.posix;
      const resolved = resolveDataDir({ platform, homedir, env: {} });
      const segments = flavor.relative(homedir, resolved).split(flavor.sep);
      return [label, segments];
    }
  );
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
  const service = new ThemeAssetService({
    dataDir,
    fetchImpl: (input) => fakeFetch(input)
  });
  await service.ensureAll();

  const { app, mcpHandler } = createApp(new GameStore(), { themes: service });
  const server = createServer((req, res) => { app(req, res); });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const port = (server.address() as AddressInfo).port;

  try {
    await check(`http://127.0.0.1:${port}`);
  } finally {
    await mcpHandler.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  }
}

describe('theme asset route', () => {
  for (const [platform, segments] of DATA_DIR_SHAPES) {
    it(`serves runtime assets from a ${platform} data directory`, async () => {
      await withThemeServer(path.join(tempDir(), ...segments), async (base) => {
        const catalog = (await (await fetch(`${base}/api/themes`)).json()) as {
          themes: unknown[];
        };
        expect(catalog.themes).toHaveLength(52);

        const asset = await fetch(`${base}/theme-assets/chesscom-neo/wK.png`);
        expect(asset.status).toBe(200);
        expect(asset.headers.get('content-type')).toContain('image/png');
        expect((await asset.arrayBuffer()).byteLength).toBe(PNG.length);

        const svg = await fetch(`${base}/theme-assets/chessnut/wK.svg`);
        expect(svg.status).toBe(200);
        expect(svg.headers.get('content-type')).toContain('image/svg+xml');
        expect(await svg.text()).toContain('<svg');

        // A request still cannot name a file outside the theme's own directory.
        const missing = await fetch(`${base}/theme-assets/chesscom-neo/../../evil.png`);
        expect(missing.status).toBe(404);
      });
    });
  }

  it('answers 404 for a theme that is not installed', async () => {
    // Downloads disabled, so only the built-in theme exists on disk.
    const service = new ThemeAssetService({
      dataDir: path.join(tempDir(), '.local', 'share', 'chess-mcp'),
      enabled: false
    });
    const { app, mcpHandler } = createApp(new GameStore(), { themes: service });
    const server = createServer((req, res) => { app(req, res); });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      expect((await fetch(`${base}/theme-assets/chesscom-neo/wK.png`)).status).toBe(404);
      expect((await fetch(`${base}/theme-assets/not-a-theme/wK.png`)).status).toBe(404);
    } finally {
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
    }
  });
});
