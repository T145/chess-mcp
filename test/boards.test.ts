import { createServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { BoardAssetService } from '../src/boards/service.js';
import { createApp } from '../src/server/app.js';
import { BOARD_BACKGROUNDS } from '../src/shared/boardBackgrounds.js';
import { ALL_BOARD_THEMES, DEFAULT_BOARD_THEME_ID } from '../src/shared/boardCatalog.js';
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
  const url = fetchUrl(input);
  return Promise.resolve(new Response(url.endsWith('.jpg') || url.endsWith('.jpeg') ? JPEG : PNG));
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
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
    expect(catalog.status.ready).toBe(catalog.status.total);
    expect(catalog.backgrounds).toHaveLength(BOARD_BACKGROUNDS.length);
    expect(catalog.themes.every((theme) => theme.textureUrl !== null)).toBe(true);
    const featured = catalog.themes.find((theme) => theme.id === 'drop-9rdwe');
    expect(featured?.previewUrl).toBe('/board-assets/drop-9rdwe/preview');
    expect(featured?.board3dUrl).toBe('/board-assets/drop-9rdwe/board3d');
    expect(featured?.coordinatesUrl).toBe('/board-assets/drop-9rdwe/coordinates');
    const beast = catalog.themes.find((theme) => theme.id === 'board-beast-games');
    expect(beast?.previewUrl).toBe('/board-assets/board-beast-games/preview');
    expect(beast?.board3dUrl).toBeNull();
    expect(beast?.coordinatesUrl).toBeNull();
    const plain = catalog.themes.find((theme) => theme.id === DEFAULT_BOARD_THEME_ID);
    expect(plain?.previewUrl).toBeNull();
    const family = catalog.backgrounds.find((background) => background.id === 'bg-c4wi9');
    expect(family?.name).toBe("Bots - Martin's Family");
    expect(family?.gameUrl).toBe('/background-assets/bg-c4wi9/game');
    expect(catalog.backgrounds.some((background) => background.id === 'bg-u3kbo')).toBe(false);

    // Drop boards come from the cosmetic host as one full-board render.
    expect(urls).toContain('https://assets-themes.chess.com/image/nudpd/200.png');
    // Event boards use the named theme folder.
    expect(urls).toContain('https://assets-themes.chess.com/image/boards/trap_door/200.png');
    // Textures use the 300 px render, not the 150 px fallback.
    expect(urls).toContain('https://images.chesscomfiles.com/chess-themes/boards/green/300.png');
    // Backdrops come from the cosmetic host, with no size segment.
    const backdrop = /assets-themes\.chess\.com\/image\/[a-z0-9]+\/background\./u;
    expect(urls.some((url) => backdrop.test(url))).toBe(true);
    // The Beast Games stage and the Classic backdrop carry explicit source URLs.
    expect(urls).toContain(
      'https://assets-themes.chess.com/image/backgrounds/trap_door/background.png'
    );
    expect(urls).toContain(
      'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large/classic.jpeg'
    );
    // Library backdrops come from the originals/large folder.
    expect(urls).toContain(
      'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large/space.png'
    );
    expect(urls).toContain(
      'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large/8_bit.jpg'
    );
    expect(urls).toContain(
      'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large/game_room.png'
    );
    expect(urls).toContain(
      'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large/event_ccl.png'
    );
    // The Martin's Family theme downloads its in-game artwork from its own drop id.
    expect(urls).toContain('https://assets-themes.chess.com/image/u3kbo/background.png');
    // Board artwork comes from the drop and event folders.
    expect(urls).toContain('https://assets-themes.chess.com/image/9rdwe/square_preview.png');
    expect(urls).toContain('https://assets-themes.chess.com/image/9rdwe/3dboard.jpg');
    expect(urls).toContain('https://assets-themes.chess.com/image/9rdwe/3dboardcoordinates.png');
    expect(urls).toContain(
      'https://assets-themes.chess.com/image/boards/trap_door/square_preview.png'
    );
    expect(urls).toContain(
      'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large/clans.jpg'
    );
    expect(urls).toContain(
      'https://images.chesscomfiles.com/chess-themes/backgrounds/originals/large/royale.jpg'
    );

    const texture = service.textureFile(DEFAULT_BOARD_THEME_ID);
    expect(texture !== null && existsSync(texture)).toBe(true);
    expect(service.textureFile('board-beast-games')).not.toBeNull();
    expect(service.boardArtFile('drop-9rdwe', 'preview')).not.toBeNull();
    expect(service.boardArtFile('drop-9rdwe', 'board3d')).not.toBeNull();
    expect(service.boardArtFile('drop-9rdwe', 'coordinates')).not.toBeNull();
    expect(service.boardArtFile('board-beast-games', 'preview')).not.toBeNull();
    expect(service.boardArtFile('board-beast-games', 'board3d')).toBeNull();
    expect(service.boardArtFile('board-default', 'preview')).toBeNull();
    expect(service.boardArtFile('drop-m7969', 'coordinates')).toBeNull();
    expect(service.boardArtFile('drop-9rdwe', 'bogus')).toBeNull();
    const jpeg = BOARD_BACKGROUNDS.find((bg) => bg.file.endsWith('.jpg'));
    const background = service.backgroundFile(jpeg?.id ?? BOARD_BACKGROUNDS[0]?.id ?? '');
    expect(background !== null && existsSync(background)).toBe(true);
    expect(service.backgroundFile('bg-trap-door')).not.toBeNull();
    expect(service.backgroundFile('bg-classic')).not.toBeNull();
    expect(service.backgroundFile('bg-cosmos')).not.toBeNull();
    expect(service.backgroundFile('bg-8-bit')).not.toBeNull();
    expect(service.backgroundFile('bg-game-room')).not.toBeNull();
    expect(service.backgroundFile('bg-collegiate-chess-league-fall')).not.toBeNull();
    expect(service.backgroundFile('bg-c4wi9')).not.toBeNull();
    expect(service.gameBackgroundFile('bg-c4wi9')).not.toBeNull();
    expect(service.gameBackgroundFile('bg-cosmos')).toBeNull();
    expect(service.backgroundFile('bg-u3kbo')).toBeNull();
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

  it('tries both texture sizes once and leaves a missing theme without a texture', async () => {
    const attempts: string[] = [];
    const service = new BoardAssetService({
      dataDir: tempDir(),
      fetchImpl: (input) => {
        const url = fetchUrl(input);
        if (url.includes('/boards/green/')) {
          attempts.push(url);
          return Promise.resolve(new Response('missing', { status: 503 }));
        }
        return fakeFetch(input);
      },
      log: () => {}
    });

    await service.ensureAll();

    // Transient retries live in the shared HTTP client (test/http.test.ts), so
    // the injected transport sees each size exactly once and the theme stays bare.
    expect(attempts.filter((url) => url.endsWith('/green/300.png'))).toHaveLength(1);
    expect(attempts.filter((url) => url.endsWith('/green/150.png'))).toHaveLength(1);
    expect(service.textureFile(DEFAULT_BOARD_THEME_ID)).toBeNull();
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

      const kinds = ['preview', 'board3d', 'coordinates'] as const;
      const artStatuses = await Promise.all(
        kinds.map(async (kind) => (await fetch(`${base}/board-assets/drop-9rdwe/${kind}`)).status)
      );
      expect(artStatuses).toEqual([200, 200, 200]);
      expect((await fetch(`${base}/board-assets/board-beast-games/preview`)).status).toBe(200);

      const backgroundId = BOARD_BACKGROUNDS[0]?.id ?? '';
      expect((await fetch(`${base}/background-assets/${backgroundId}`)).status).toBe(200);
      expect((await fetch(`${base}/background-assets/bg-c4wi9/game`)).status).toBe(200);

      expect((await fetch(`${base}/board-assets/board-nope.png`)).status).toBe(404);
      expect((await fetch(`${base}/board-assets/board-default/preview`)).status).toBe(404);
      expect((await fetch(`${base}/board-assets/drop-9rdwe/bogus`)).status).toBe(404);
      expect((await fetch(`${base}/background-assets/bg-nope`)).status).toBe(404);
      expect((await fetch(`${base}/background-assets/bg-nope/game`)).status).toBe(404);
      expect((await fetch(`${base}/background-assets/bg-cosmos/game`)).status).toBe(404);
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
