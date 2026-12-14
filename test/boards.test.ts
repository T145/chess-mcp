import { createServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { BoardAssetService } from '../src/boards/service.js';
import { createApp } from '../src/server/app.js';
import {
  ALL_BOARD_THEMES,
  BOARD_BACKGROUNDS,
  BOARD_THEMES,
  DROP_BOARDS,
  DEFAULT_BOARD_THEME_ID,
  baseBoardCatalog,
  isBackgroundId,
  isBoardThemeId
} from '../src/shared/boards.js';
import { GameStore } from '../src/store.js';

const createdDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-boards-'));
  createdDirs.push(dir);
  return dir;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

type ReadonlyFetchInput = string | Readonly<URL> | Readonly<Request>;

function fetchUrl(input: ReadonlyFetchInput): string {
  return typeof input === 'string' ? input : 'url' in input ? input.url : input.toString();
}

function fakeFetch(input: ReadonlyFetchInput): Promise<Response> {
  return Promise.resolve(new Response(fetchUrl(input).endsWith('.jpg') ? JPEG : PNG));
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('board catalog', { tags: ['integration'] }, () => {
  it('exposes distinct boards and backdrops with provenance', () => {
    expect(BOARD_THEMES.length).toBeGreaterThan(20);
    expect(BOARD_BACKGROUNDS.length).toBeGreaterThan(40);
    expect(new Set(BOARD_THEMES.map((theme) => theme.id)).size).toBe(BOARD_THEMES.length);
    expect(new Set(BOARD_BACKGROUNDS.map((bg) => bg.id)).size).toBe(BOARD_BACKGROUNDS.length);

    // De-duplicated by what is actually rendered, so no two boards share a look.
    const looks = new Set(
      BOARD_THEMES.map((theme) => `${theme.light}${theme.dark}${theme.texture}`)
    );
    expect(looks.size).toBe(BOARD_THEMES.length);

    for (const theme of BOARD_THEMES) {
      expect(theme.light).toMatch(/^#[0-9a-f]{6}$/u);
      expect(theme.dark).toMatch(/^#[0-9a-f]{6}$/u);
      expect(theme.license).toBe('All rights reserved');
    }

    expect(isBoardThemeId(DEFAULT_BOARD_THEME_ID)).toBe(true);
    expect(isBoardThemeId('board-nope')).toBe(false);
    expect(isBackgroundId(BOARD_BACKGROUNDS[0]?.id ?? '')).toBe(true);
    expect(isBackgroundId('bg-nope')).toBe(false);
  });

  it('answers with colours only when no assets are installed', () => {
    const catalog = baseBoardCatalog();
    expect(catalog.themes).toHaveLength(ALL_BOARD_THEMES.length);
    expect(catalog.themes.every((theme) => theme.textureUrl === null)).toBe(true);
    expect(catalog.backgrounds).toHaveLength(0);
    expect(catalog.status.phase).toBe('disabled');
  });
});


describe('BoardAssetService', { tags: ['integration'] }, () => {
  it('downloads textures and backdrops once, then serves them', async () => {
    const dir = tempDir();
    const urls: string[] = [];
    const service = new BoardAssetService({
      dataDir: dir,
      fetchImpl: (input) => {
        urls.push(fetchUrl(input));
        return fakeFetch(input);
      },
      log: () => {}
    });

    expect(service.catalog().themes.every((theme) => theme.textureUrl === null)).toBe(true);
    await service.ensureAll();

    const catalog = service.catalog();
    expect(catalog.status.phase).toBe('ready');
    expect(catalog.status.error).toBeNull();
    expect(catalog.backgrounds).toHaveLength(BOARD_BACKGROUNDS.length);
    expect(catalog.themes.every((theme) => theme.textureUrl !== null)).toBe(true);

    // Drop boards come from the cosmetic host as one full-board render.
    expect(urls).toContain('https://assets-themes.chess.com/image/nudpd/200.png');
    // Textures use the 300 px render, not the 150 px fallback.
    expect(urls).toContain('https://images.chesscomfiles.com/chess-themes/boards/green/300.png');
    // Backdrops come from the cosmetic host, with no size segment.
    const backdrop = /assets-themes\.chess\.com\/image\/[a-z0-9]+\/background\./u;
    expect(urls.some((url) => backdrop.test(url))).toBe(true);

    const texture = service.textureFile(DEFAULT_BOARD_THEME_ID);
    expect(texture !== null && existsSync(texture)).toBe(true);
    const jpeg = BOARD_BACKGROUNDS.find((bg) => bg.file.endsWith('.jpg'));
    const background = service.backgroundFile(jpeg?.id ?? BOARD_BACKGROUNDS[0]?.id ?? '');
    expect(background !== null && existsSync(background)).toBe(true);
    expect(service.textureFile('board-nope')).toBeNull();
    expect(service.backgroundFile('bg-nope')).toBeNull();

    const requests = urls.length;
    await service.ensureAll();
    expect(urls.length).toBe(requests);
  });

  it('falls back to the 150 px texture when 300 is missing', async () => {
    const urls: string[] = [];
    const service = new BoardAssetService({
      dataDir: tempDir(),
      fetchImpl: (input) => {
        const url = fetchUrl(input);
        urls.push(url);
        if (url.includes('/boards/green/300.png')) {
          return Promise.resolve(new Response('missing', { status: 403 }));
        }
        return fakeFetch(input);
      },
      log: () => {}
    });

    await service.ensureAll();
    expect(urls).toContain('https://images.chesscomfiles.com/chess-themes/boards/green/150.png');
    expect(service.textureFile(DEFAULT_BOARD_THEME_ID)).not.toBeNull();
  });

  it('does nothing when downloads are disabled', async () => {
    let requests = 0;
    const service = new BoardAssetService({
      dataDir: tempDir(),
      enabled: false,
      fetchImpl: (input) => {
        requests += 1;
        return fakeFetch(input);
      }
    });

    await service.ensureAll();
    expect(requests).toBe(0);
    expect(service.catalog().status.phase).toBe('disabled');
  });
});

describe('board routes', { tags: ['integration'] }, () => {
  it('serves the catalog, textures and backdrops', async () => {
    const service = new BoardAssetService({ dataDir: tempDir(), fetchImpl: fakeFetch });
    await service.ensureAll();

    const { app, mcpHandler } = createApp(new GameStore(), { boards: service });
    const server = createServer((req, res) => {
      app(req, res);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const catalog = (await (await fetch(`${base}/api/boards`)).json()) as {
        themes: { id: string; textureUrl: string | null }[];
        backgrounds: unknown[];
      };
      expect(catalog.themes).toHaveLength(ALL_BOARD_THEMES.length);
      expect(catalog.backgrounds).toHaveLength(BOARD_BACKGROUNDS.length);

      const texture = await fetch(`${base}/board-assets/${DEFAULT_BOARD_THEME_ID}.png`);
      expect(texture.status).toBe(200);
      expect(texture.headers.get('content-type')).toContain('image/png');

      const backgroundId = BOARD_BACKGROUNDS[0]?.id ?? '';
      expect((await fetch(`${base}/background-assets/${backgroundId}`)).status).toBe(200);

      expect((await fetch(`${base}/board-assets/board-nope.png`)).status).toBe(404);
      expect((await fetch(`${base}/background-assets/bg-nope`)).status).toBe(404);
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


describe('drop boards', { tags: ['integration'] }, () => {
  it('ships a board render per drop, with sampled square colours', () => {
    expect(DROP_BOARDS.length).toBeGreaterThan(40);
    const named = DROP_BOARDS.map((board) => board.name);
    expect(named).toContain('Endgame Heroes');
    expect(named).toContain('Band Class');
    expect(new Set(DROP_BOARDS.map((board) => board.id)).size).toBe(DROP_BOARDS.length);

    for (const board of DROP_BOARDS) {
      expect(board.texture).toBeNull();
      expect(board.drop?.file).toMatch(/^200\.(png|jpg)$/u);
      expect(board.light).toMatch(/^#[0-9a-f]{6}$/u);
      expect(board.dark).toMatch(/^#[0-9a-f]{6}$/u);
      expect(isBoardThemeId(board.id)).toBe(true);
    }
    // No board id is shared between the two families.
    const classic = new Set(BOARD_THEMES.map((board) => board.id));
    expect(DROP_BOARDS.some((board) => classic.has(board.id))).toBe(false);
  });
});
