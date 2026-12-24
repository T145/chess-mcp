import { existsSync, readFileSync, renameSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  PIECE_CODES,
  RUNTIME_PIECE_THEMES,
  pieceThemeEntry,
  type PieceCode,
  type PieceFileNaming,
  type PieceThemeAssetStatus,
  type PieceThemeCatalogEntry,
  type PieceThemeCatalogResponse,
  type RuntimePieceThemeDefinition
} from '../shared/pieceThemes.js';
import type { FetchLike } from '../shared/fetch.js';

const CHESSCOM_BASE = 'https://images.chesscomfiles.com/chess-themes/pieces';
/** Cosmetic sets use their own host, keyed by an opaque catalog id, not a name. */
const CHESSCOM_ASSETS_BASE = 'https://assets-themes.chess.com/image';
/** Named theme folders, e.g. the Trap Door edition's `trap_door` set. */
const CHESSCOM_THEME_BASE = 'https://assets-themes.chess.com/image/pieces';
/**
 * Chess.com renders each piece at a size given by the URL path segment. 300 px is
 * the biggest most sets publish, but the board CDN answers 403 for anything larger
 * and `dark` stops at 150. The cosmetic host publishes exactly 150 and 300 and
 * answers 404 elsewhere. Either way, walk the sizes from largest down and keep the
 * first that responds.
 */
const CHESSCOM_SIZES = [300, 150] as const;

/**
 * Each host names its twelve files differently: Lichess writes `wK.svg`,
 * ShareChess `kw.svg` (piece, then colour), PyChess `wk.svg` and ansuz
 * `WhiteKing.svg`. Spelling the names out beats deriving them — ShareChess's
 * `bb.svg` is the black bishop, which reads like the code `bB` but is not the
 * same rule as Lichess's.
 */
const PIECE_FILE_NAMES: Readonly<Record<PieceFileNaming, Readonly<Record<PieceCode, string>>>> = {
  wK: {
    wK: 'wK',
    wQ: 'wQ',
    wR: 'wR',
    wB: 'wB',
    wN: 'wN',
    wP: 'wP',
    bK: 'bK',
    bQ: 'bQ',
    bR: 'bR',
    bB: 'bB',
    bN: 'bN',
    bP: 'bP'
  },
  wk: {
    wK: 'wk',
    wQ: 'wq',
    wR: 'wr',
    wB: 'wb',
    wN: 'wn',
    wP: 'wp',
    bK: 'bk',
    bQ: 'bq',
    bR: 'br',
    bB: 'bb',
    bN: 'bn',
    bP: 'bp'
  },
  kw: {
    wK: 'kw',
    wQ: 'qw',
    wR: 'rw',
    wB: 'bw',
    wN: 'nw',
    wP: 'pw',
    bK: 'kb',
    bQ: 'qb',
    bR: 'rb',
    bB: 'bb',
    bN: 'nb',
    bP: 'pb'
  },
  WhiteKing: {
    wK: 'WhiteKing',
    wQ: 'WhiteQueen',
    wR: 'WhiteRook',
    wB: 'WhiteBishop',
    wN: 'WhiteKnight',
    wP: 'WhitePawn',
    bK: 'BlackKing',
    bQ: 'BlackQueen',
    bR: 'BlackRook',
    bB: 'BlackBishop',
    bN: 'BlackKnight',
    bP: 'BlackPawn'
  }
};

const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp/0.1; theme-assets)';
const ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;
const PIECE_CODE_SET: ReadonlySet<string> = new Set(PIECE_CODES);

type PieceThemeSource = Pick<RuntimePieceThemeDefinition, 'assetSource' | 'extension'>;

interface PieceThemeAssetServiceOptions {
  dataDir: string;
  /** The sets to manage; the shipped catalog unless a test narrows it. */
  themes?: readonly RuntimePieceThemeDefinition[];
  /** False when the user disabled automatic downloads. */
  enabled?: boolean;
  readonly fetchImpl?: FetchLike;
  log?: (message: string) => void;
}

function isAsset(file: string, extension: 'svg' | 'png'): boolean {
  try {
    const bytes = readFileSync(file);
    if (extension === 'png') {
      return (
        bytes.length > 8 && bytes[0] === 0x89 && bytes.subarray(1, 4).toString('latin1') === 'PNG'
      );
    }
    return bytes.includes('<svg');
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Owns the downloadable piece sets. Files live in
 * `<data-dir>/piece-themes/<theme-id>/<piece>.<ext>` and are served by the HTTP
 * app at `/piece-theme-assets/<theme-id>/<file>`.
 */
export class PieceThemeAssetService {
  readonly root: string;
  private readonly themes: readonly RuntimePieceThemeDefinition[];
  private readonly enabled: boolean;
  private readonly fetchImpl: FetchLike;
  private readonly log: (message: string) => void;
  private readonly complete = new Set<string>();
  private status: PieceThemeAssetStatus;
  private inFlight: Promise<void> | null = null;

  constructor(options: Readonly<PieceThemeAssetServiceOptions>) {
    const base = path.resolve(options.dataDir);
    this.root = path.join(base, 'piece-themes');
    // Builds before the rename wrote to `<data-dir>/themes`; moving the folder
    // keeps an existing cache instead of downloading every set again.
    const legacy = path.join(base, 'themes');
    if (existsSync(legacy) && !existsSync(this.root)) {
      try {
        renameSync(legacy, this.root);
      } catch {
        // A locked folder only costs a re-download; the new path wins either way.
      }
    }
    this.themes = options.themes ?? RUNTIME_PIECE_THEMES;
    this.enabled = options.enabled ?? true;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? (() => {});
    this.status = {
      phase: this.enabled ? 'idle' : 'disabled',
      ready: 0,
      total: this.themes.length,
      error: null
    };
  }

  statusInfo(): PieceThemeAssetStatus {
    return { ...this.status };
  }

  /** Download any missing runtime theme files. Safe to call repeatedly. */
  ensureAll(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    if (this.inFlight) return this.inFlight;

    this.inFlight = this.downloadAll().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  catalog(): PieceThemeCatalogResponse {
    const themes: PieceThemeCatalogEntry[] = this.themes
      .filter((theme) => this.isComplete(theme))
      .map((theme) => pieceThemeEntry(theme, `/piece-theme-assets/${theme.id}`));

    return { themes, status: this.statusInfo() };
  }

  /** Absolute path for a complete runtime theme asset, or null. */
  assetFile(pieceThemeId: string, file: string): string | null {
    const theme = this.themes.find((candidate) => candidate.id === pieceThemeId);
    if (!theme) return null;
    const suffix = `.${theme.extension}`;
    if (!file.endsWith(suffix)) return null;
    const code = file.slice(0, -suffix.length);
    if (!PIECE_CODE_SET.has(code)) return null;

    const target = path.join(this.root, theme.id, `${code}.${theme.extension}`);
    return existsSync(target) && isAsset(target, theme.extension) ? target : null;
  }

  private isComplete(theme: Readonly<RuntimePieceThemeDefinition>): boolean {
    if (this.complete.has(theme.id)) return true;
    const done = PIECE_CODES.every((code) =>
      isAsset(path.join(this.root, theme.id, `${code}.${theme.extension}`), theme.extension)
    );
    if (done) this.complete.add(theme.id);
    return done;
  }

  private async downloadAll(): Promise<void> {
    this.status = { ...this.status, phase: 'downloading', error: null };
    this.log(`Piece themes: checking ${this.themes.length} runtime sets in ${this.root}`);
    const failureCount = await this.processThemes(0);

    const ready = this.themes.filter((theme) => this.isComplete(theme)).length;
    this.status = {
      phase: ready > 0 ? 'ready' : 'failed',
      ready,
      total: this.themes.length,
      error: failureCount > 0 ? `${failureCount} theme(s) could not be downloaded` : null
    };
    this.log(`Piece themes: ${ready}/${this.themes.length} runtime sets ready`);
  }

  private async processThemes(index: number): Promise<number> {
    const theme = this.themes[index];
    if (!theme) return 0;
    let failures = 0;
    if (!this.isComplete(theme)) {
      try {
        await this.downloadTheme(theme);
      } catch (error) {
        failures += 1;
        const message = error instanceof Error ? error.message : String(error);
        this.log(`Theme ${theme.id} failed: ${message}`);
      }
    }
    return failures + (await this.processThemes(index + 1));
  }

  private async downloadTheme(theme: Readonly<RuntimePieceThemeDefinition>): Promise<void> {
    const directory = path.join(this.root, theme.id);
    await mkdir(directory, { recursive: true });
    await Promise.all(
      PIECE_CODES.map(async (code) => {
        const target = path.join(directory, `${code}.${theme.extension}`);
        if (isAsset(target, theme.extension)) return;
        const bytes = await this.fetchAsset(theme, code);
        await writeFile(target, bytes);
      })
    );
    this.complete.delete(theme.id);
    if (this.isComplete(theme)) this.complete.add(theme.id);
  }

  private fetchAsset(
    theme: Readonly<RuntimePieceThemeDefinition>,
    code: PieceCode,
    index = 0
  ): Promise<Buffer> {
    // Mirrors are fallbacks only when they use the same file format as the entry.
    const sources: readonly PieceThemeSource[] = [
      theme,
      ...(theme.mirrors ?? []).filter((mirror) => mirror.extension === theme.extension)
    ];
    const source = sources[index];
    if (source === undefined) {
      return Promise.reject(new Error(`no source for ${theme.id}/${code}`));
    }
    return this.fetchFrom(source, code).catch((error: unknown) => {
      if (index + 1 >= sources.length) throw error;
      return this.fetchAsset(theme, code, index + 1);
    });
  }

  private fetchFrom(source: PieceThemeSource, code: PieceCode): Promise<Buffer> {
    const assetSource = source.assetSource;
    if (assetSource.type === 'chesscom') {
      return this.fetchSizedPiece(CHESSCOM_BASE, assetSource.slug, code);
    }
    if (assetSource.type === 'chesscomAssets') {
      return this.fetchSizedPiece(CHESSCOM_ASSETS_BASE, assetSource.slug, code);
    }
    if (assetSource.type === 'chesscomTheme') {
      return this.fetchSizedPiece(CHESSCOM_THEME_BASE, assetSource.slug, code);
    }
    if (assetSource.type === 'folder') {
      const file = `${PIECE_FILE_NAMES[assetSource.naming][code]}.${source.extension}`;
      return this.fetchFile(`${assetSource.url}${file}`, source.extension);
    }
    return this.fetchFile(assetSource.files[code], source.extension);
  }

  /**
   * Try the known Chess.com render sizes largest-first. Only the final candidate
   * is retried: a missing size is a permanent 403 or 404, not a transient blip.
   * Recursive like `fetchFile`, which keeps the cascade sequential without an
   * `await` inside a loop.
   */
  private async fetchSizedPiece(
    base: string,
    slug: string,
    code: PieceCode,
    index = 0,
    lastError: unknown = null
  ): Promise<Buffer> {
    const size = CHESSCOM_SIZES[index];
    if (size === undefined) {
      throw new Error(`no Chess.com render for ${slug}/${code}`, {
        cause: lastError instanceof Error ? lastError : undefined
      });
    }
    const url = `${base}/${slug}/${size}/${code.toLowerCase()}.png`;
    const maxAttempts = index === CHESSCOM_SIZES.length - 1 ? ATTEMPTS : 1;
    try {
      return await this.fetchFile(url, 'png', 1, maxAttempts);
    } catch (error) {
      return this.fetchSizedPiece(base, slug, code, index + 1, error);
    }
  }

  private async fetchFile(
    url: string,
    extension: 'svg' | 'png',
    attempt = 1,
    maxAttempts = ATTEMPTS
  ): Promise<Buffer> {
    try {
      const response = await this.fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);

      if (extension === 'svg') {
        const text = await response.text();
        if (!text.includes('<svg')) throw new Error(`expected an SVG at ${url}`);
        return Buffer.from(text, 'utf8');
      }

      const bytes = Buffer.from(await response.arrayBuffer());
      const isPngBytes =
        bytes.length > 8 && bytes[0] === 0x89 && bytes.subarray(1, 4).toString('latin1') === 'PNG';
      if (!isPngBytes) throw new Error(`expected a PNG at ${url}`);
      return bytes;
    } catch (error) {
      if (attempt >= maxAttempts) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(message, { cause: error });
      }
      await sleep(300 * attempt);
      return this.fetchFile(url, extension, attempt + 1, maxAttempts);
    }
  }
}

export type PieceThemeRoutes = Pick<PieceThemeAssetService, 'catalog' | 'assetFile'>;
