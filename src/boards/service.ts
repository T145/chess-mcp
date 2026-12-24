import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { BOARD_BACKGROUNDS } from '../shared/boardBackgrounds.js';
import { ALL_BOARD_THEMES, BOARD_ASSET_TOTAL } from '../shared/boardCatalog.js';
import type {
  BoardArtKind,
  BoardBackgroundDefinition,
  BoardBackgroundEntry,
  BoardBackgroundImage,
  BoardCatalogResponse,
  BoardThemeDefinition,
  BoardThemeEntry
} from '../shared/boardTypes.js';
import { isPngFile } from '../shared/assets.js';
import type { FetchLike } from '../shared/fetch.js';
import type { PieceThemeAssetStatus } from '../shared/pieceThemes.js';

const BOARD_TEXTURE_BASE = 'https://images.chesscomfiles.com/chess-themes/boards';
/** The cosmetic host serves both the drop boards and the drop backdrops. */
const BACKGROUND_BASE = 'https://assets-themes.chess.com/image';
/**
 * Board textures follow the piece renders: 300 px is the largest Chess.com
 * publishes and 150 px is the board library's own default, so walk largest-first.
 */
const BOARD_SIZES = [300, 150] as const;
const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp/0.1; board-assets)';
const ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;
const BOARD_ART_KINDS: readonly BoardArtKind[] = ['preview', 'board3d', 'coordinates'];

interface BoardAssetServiceOptions {
  dataDir: string;
  /** False when the user disabled automatic downloads. */
  enabled?: boolean;
  readonly fetchImpl?: FetchLike;
  log?: (message: string) => void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function extensionOf(file: string): 'png' | 'jpg' {
  return file.endsWith('.jpg') || file.endsWith('.jpeg') ? 'jpg' : 'png';
}

/** Extension a board's artwork is stored and served under. */
function textureExtension(theme: Readonly<BoardThemeDefinition>): 'png' | 'jpg' {
  const source = theme.image ?? theme.drop?.file;
  return source ? extensionOf(source) : 'png';
}

/** Extension a backdrop artwork is stored and served under. */
function backgroundExtension(image: Readonly<BoardBackgroundImage>): 'png' | 'jpg' {
  return extensionOf(image.url ?? image.file);
}

/** The stored name of a theme's in-game artwork. */
function gameBackgroundName(backgroundId: string): string {
  return `${backgroundId}-game`;
}

function isBoardArtKind(value: string): value is BoardArtKind {
  return BOARD_ART_KINDS.some((kind) => kind === value);
}

function boardArtName(themeId: string, kind: BoardArtKind): string {
  return `${themeId}-${kind}`;
}

/** A backdrop artwork's remote URL: its explicit source, or its drop catalog id. */
function backgroundUrl(backgroundId: string, image: Readonly<BoardBackgroundImage>): string {
  return image.url ?? `${BACKGROUND_BASE}/${backgroundId.replace(/^bg-/u, '')}/${image.file}`;
}

function findBackground(backgroundId: string): BoardBackgroundDefinition | undefined {
  return BOARD_BACKGROUNDS.find((candidate) => candidate.id === backgroundId);
}

/**
 * Owns the board textures, extra board artwork and backdrops. Textures live in
 * `<data-dir>/boards/<theme-id>.<ext>`, extra board artwork in
 * `<data-dir>/boards/<theme-id>-<kind>.<ext>` (`preview`, `board3d` or
 * `coordinates`), and backdrops in `<data-dir>/backgrounds/<background-id>.<ext>`
 * (a theme's in-game artwork as `<background-id>-game.<ext>`). Served by the HTTP
 * app at `/board-assets/<theme-id>.<ext>`, `/board-assets/<theme-id>/<kind>`,
 * `/background-assets/<background-id>` and `/background-assets/<background-id>/game`.
 *
 * Square colours are catalog data rather than an asset, so every board is
 * playable on a cold cache; only the texture, artwork and backdrop need downloading.
 */
export class BoardAssetService {
  readonly root: string;
  readonly backgroundsRoot: string;
  private readonly enabled: boolean;
  private readonly fetchImpl: FetchLike;
  private readonly log: (message: string) => void;
  private status: PieceThemeAssetStatus;
  private inFlight: Promise<void> | null = null;

  constructor(options: Readonly<BoardAssetServiceOptions>) {
    const base = path.resolve(options.dataDir);
    this.root = path.join(base, 'boards');
    this.backgroundsRoot = path.join(base, 'backgrounds');
    this.enabled = options.enabled ?? true;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? (() => {});
    this.status = {
      phase: this.enabled ? 'idle' : 'disabled',
      ready: 0,
      total: BOARD_ASSET_TOTAL,
      error: null
    };
  }

  statusInfo(): PieceThemeAssetStatus {
    return { ...this.status };
  }

  /** Download any missing texture or backdrop. Safe to call repeatedly. */
  ensureAll(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    if (this.inFlight) return this.inFlight;

    this.inFlight = this.downloadAll().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  catalog(): BoardCatalogResponse {
    const themes: BoardThemeEntry[] = ALL_BOARD_THEMES.map((theme) => {
      const ready = this.textureFile(theme.id) !== null;
      return {
        ...theme,
        textureUrl: ready ? `/board-assets/${theme.id}.${textureExtension(theme)}` : null,
        previewUrl: this.boardArtUrl(theme.id, 'preview'),
        board3dUrl: this.boardArtUrl(theme.id, 'board3d'),
        coordinatesUrl: this.boardArtUrl(theme.id, 'coordinates')
      };
    });
    const backgrounds: BoardBackgroundEntry[] = [];
    for (const background of BOARD_BACKGROUNDS) {
      if (this.backgroundFile(background.id) === null) continue;
      const { game, ...image } = background;
      backgrounds.push({
        ...image,
        url: `/background-assets/${background.id}`,
        ...(game !== undefined && this.gameBackgroundFile(background.id) !== null
          ? { gameUrl: `/background-assets/${background.id}/game` }
          : {})
      });
    }

    return { themes, backgrounds, status: this.statusInfo() };
  }

  /** Absolute path for a ready board texture, or null. */
  textureFile(boardThemeId: string): string | null {
    const theme = ALL_BOARD_THEMES.find((candidate) => candidate.id === boardThemeId);
    if (!theme) return null;
    const file = path.join(this.root, `${theme.id}.${textureExtension(theme)}`);
    if (!existsSync(file)) return null;
    // A drop board can be a JPEG render, so only PNGs get the byte check.
    return textureExtension(theme) === 'png' && !isPngFile(file) ? null : file;
  }

  /** Absolute path for a ready board artwork, or null. */
  boardArtFile(themeId: string, kind: string): string | null {
    if (!isBoardArtKind(kind)) return null;
    const theme = ALL_BOARD_THEMES.find((candidate) => candidate.id === themeId);
    const source = theme?.art?.[kind];
    if (theme === undefined || source === undefined) return null;
    const extension = extensionOf(source);
    const file = path.join(this.root, `${boardArtName(theme.id, kind)}.${extension}`);
    if (!existsSync(file)) return null;
    return extension === 'png' && !isPngFile(file) ? null : file;
  }

  private boardArtUrl(themeId: string, kind: BoardArtKind): string | null {
    return this.boardArtFile(themeId, kind) === null ? null : `/board-assets/${themeId}/${kind}`;
  }

  /** Absolute path for a ready backdrop, or null. */
  backgroundFile(backgroundId: string): string | null {
    const background = findBackground(backgroundId);
    return background ? this.storedBackgroundFile(background.id, background) : null;
  }

  /** Absolute path for a theme's ready in-game artwork, or null. */
  gameBackgroundFile(backgroundId: string): string | null {
    const background = findBackground(backgroundId);
    if (background === undefined || background.game === undefined) return null;
    return this.storedBackgroundFile(gameBackgroundName(background.id), background.game);
  }

  /** Absolute path for one stored backdrop artwork, or null. */
  private storedBackgroundFile(name: string, image: Readonly<BoardBackgroundImage>): string | null {
    const extension = backgroundExtension(image);
    const file = path.join(this.backgroundsRoot, `${name}.${extension}`);
    if (!existsSync(file)) return null;
    // A backdrop can be a JPEG photograph, so only PNGs get the byte check.
    return extension === 'png' && !isPngFile(file) ? null : file;
  }

  private async downloadAll(): Promise<void> {
    this.status = { ...this.status, phase: 'downloading', error: null };
    this.log(
      `Boards: checking ${ALL_BOARD_THEMES.length} board themes and ${BOARD_BACKGROUNDS.length} backdrops`
    );
    await mkdir(this.root, { recursive: true });
    await mkdir(this.backgroundsRoot, { recursive: true });

    let failures = 0;
    failures += await this.processBoards(0);
    failures += await this.processBackdrops(0);

    const ready = this.readyCount();
    this.status = {
      phase: ready > 0 ? 'ready' : 'failed',
      ready,
      total: BOARD_ASSET_TOTAL,
      error: failures > 0 ? `${failures} board asset(s) could not be downloaded` : null
    };
    this.log(`Boards: ${ready}/${BOARD_ASSET_TOTAL} assets ready`);
  }

  /**
   * Fetch one board theme at a time, tallying failures so a single dead slug
   * cannot sink the rest. Recursive rather than a loop, which keeps the passes
   * sequential without an `await` inside a loop.
   */
  private async processBoards(index: number): Promise<number> {
    const theme = ALL_BOARD_THEMES[index];
    if (!theme) return 0;
    let failures = 0;
    if (!this.boardReady(theme)) {
      try {
        await this.downloadBoard(theme);
      } catch (error) {
        failures += 1;
        this.log(
          `Board ${theme.id} failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    return failures + (await this.processBoards(index + 1));
  }

  private boardReady(theme: Readonly<BoardThemeDefinition>): boolean {
    if (this.textureFile(theme.id) === null) return false;
    return BOARD_ART_KINDS.every(
      (kind) => theme.art?.[kind] === undefined || this.boardArtFile(theme.id, kind) !== null
    );
  }

  private async downloadBoard(theme: Readonly<BoardThemeDefinition>): Promise<void> {
    if (this.textureFile(theme.id) === null) await this.downloadTexture(theme);
    await this.downloadBoardArt(theme);
  }

  private async downloadBoardArt(theme: Readonly<BoardThemeDefinition>, index = 0): Promise<void> {
    const kind = BOARD_ART_KINDS[index];
    if (kind === undefined) return;
    const source = theme.art?.[kind];
    if (source !== undefined && this.boardArtFile(theme.id, kind) === null) {
      const extension = extensionOf(source);
      const target = path.join(this.root, `${boardArtName(theme.id, kind)}.${extension}`);
      await writeFile(target, await this.fetchFile(source, extension === 'png' ? 'png' : 'bytes'));
    }
    await this.downloadBoardArt(theme, index + 1);
  }

  private async processBackdrops(index: number): Promise<number> {
    const background = BOARD_BACKGROUNDS[index];
    if (!background) return 0;
    let failures = 0;
    const ready =
      this.backgroundFile(background.id) !== null &&
      (background.game === undefined || this.gameBackgroundFile(background.id) !== null);
    if (!ready) {
      try {
        await this.downloadBackground(background);
      } catch (error) {
        failures += 1;
        const message = error instanceof Error ? error.message : String(error);
        this.log(`Background ${background.id} failed: ${message}`);
      }
    }
    return failures + (await this.processBackdrops(index + 1));
  }

  private readyCount(): number {
    const boards = ALL_BOARD_THEMES.reduce(
      (ready, theme) =>
        ready + (this.textureFile(theme.id) === null ? 0 : 1) + this.readyBoardArtCount(theme),
      0
    );
    const backdrops = BOARD_BACKGROUNDS.reduce(
      (ready, background) =>
        ready +
        (this.backgroundFile(background.id) === null ? 0 : 1) +
        (this.gameBackgroundFile(background.id) === null ? 0 : 1),
      0
    );
    return boards + backdrops;
  }

  private readyBoardArtCount(theme: Readonly<BoardThemeDefinition>): number {
    return BOARD_ART_KINDS.reduce(
      (ready, kind) =>
        ready +
        (theme.art?.[kind] !== undefined && this.boardArtFile(theme.id, kind) !== null ? 1 : 0),
      0
    );
  }

  /** Fetch one board's artwork: a named theme render, a drop render, or a texture. */
  private async downloadTexture(theme: Readonly<BoardThemeDefinition>): Promise<void> {
    const target = path.join(this.root, `${theme.id}.${textureExtension(theme)}`);
    if (theme.image) {
      await writeFile(target, await this.fetchFile(theme.image, 'png'));
      return;
    }
    if (theme.drop) {
      const url = `${BACKGROUND_BASE}/${theme.drop.id}/${theme.drop.file}`;
      await writeFile(target, await this.fetchFile(url, 'bytes'));
      return;
    }
    if (theme.texture === null) return;
    await writeFile(target, await this.fetchTexture(theme.texture));
  }

  private async downloadBackground(background: Readonly<BoardBackgroundDefinition>): Promise<void> {
    await this.writeBackground(background.id, background, backgroundUrl(background.id, background));
    if (background.game !== undefined) {
      await this.writeBackground(
        gameBackgroundName(background.id),
        background.game,
        backgroundUrl(background.id, background.game)
      );
    }
  }

  private async writeBackground(
    name: string,
    image: Readonly<BoardBackgroundImage>,
    url: string
  ): Promise<void> {
    const target = path.join(this.backgroundsRoot, `${name}.${backgroundExtension(image)}`);
    await writeFile(target, await this.fetchFile(url, 'bytes'));
  }

  /** Try the known Chess.com texture sizes largest-first. */
  private async fetchTexture(slug: string, index = 0, lastError: unknown = null): Promise<Buffer> {
    const size = BOARD_SIZES[index];
    if (size === undefined) {
      throw new Error(`no Chess.com texture for ${slug}`, {
        cause: lastError instanceof Error ? lastError : undefined
      });
    }
    const maxAttempts = index === BOARD_SIZES.length - 1 ? ATTEMPTS : 1;
    try {
      return await this.fetchFile(
        `${BOARD_TEXTURE_BASE}/${slug}/${size}.png`,
        'png',
        1,
        maxAttempts
      );
    } catch (error) {
      return this.fetchTexture(slug, index + 1, error);
    }
  }

  private async fetchFile(
    url: string,
    kind: 'png' | 'bytes',
    attempt = 1,
    maxAttempts = ATTEMPTS
  ): Promise<Buffer> {
    try {
      const response = await this.fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (kind === 'png' && !(bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50)) {
        throw new Error(`expected a PNG at ${url}`);
      }
      return bytes;
    } catch (error) {
      if (attempt >= maxAttempts) {
        throw new Error(error instanceof Error ? error.message : String(error), { cause: error });
      }
      await sleep(300 * attempt);
      return this.fetchFile(url, kind, attempt + 1, maxAttempts);
    }
  }
}

export type BoardRoutes = Pick<
  BoardAssetService,
  'catalog' | 'textureFile' | 'boardArtFile' | 'backgroundFile' | 'gameBackgroundFile'
>;
