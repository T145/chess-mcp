import { existsSync, readFileSync, renameSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  BUILTIN_PIECE_THEME,
  PIECE_CODES,
  RUNTIME_PIECE_THEMES,
  pieceThemeEntry,
  type PieceCode,
  type RuntimePieceThemeDefinition,
  type PieceThemeAssetStatus,
  type PieceThemeCatalogEntry,
  type PieceThemeCatalogResponse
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
 * and `chesskid` and `dark` stop at 150. The cosmetic host publishes exactly 150
 * and 300 and answers 404 elsewhere. Either way, walk the sizes from largest down
 * and keep the first that responds.
 */
const CHESSCOM_SIZES = [300, 150] as const;
const LICHESS_BASE = 'https://raw.githubusercontent.com/lichess-org/lila/master/public/piece';
const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp/0.1; theme-assets)';
const ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;
const PIECE_CODE_SET: ReadonlySet<string> = new Set(PIECE_CODES);

interface PieceThemeAssetServiceOptions {
  dataDir: string;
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
 * Owns the runtime piece sets (permissive Lichess SVGs and local Chess.com /
 * Neo Angle PNGs). Files live in `<data-dir>/piece-themes/<theme-id>/<piece>.<ext>`
 * and are served by the HTTP app at `/piece-theme-assets/<theme-id>/<file>`.
 */
export class PieceThemeAssetService {
  readonly root: string;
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
    this.enabled = options.enabled ?? true;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? (() => {});
    this.status = {
      phase: this.enabled ? 'idle' : 'disabled',
      ready: 0,
      total: RUNTIME_PIECE_THEMES.length,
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
    const themes: PieceThemeCatalogEntry[] = [
      pieceThemeEntry(BUILTIN_PIECE_THEME),
      ...RUNTIME_PIECE_THEMES.filter((theme) => this.isComplete(theme)).map((theme) =>
        pieceThemeEntry(theme, `/piece-theme-assets/${theme.id}`)
      )
    ];

    return { themes, status: this.statusInfo() };
  }

  /** Absolute path for a complete runtime theme asset, or null. */
  assetFile(pieceThemeId: string, file: string): string | null {
    const theme = RUNTIME_PIECE_THEMES.find((candidate) => candidate.id === pieceThemeId);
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
    this.log(`Piece themes: checking ${RUNTIME_PIECE_THEMES.length} runtime sets in ${this.root}`);
    const failureCount = await this.processThemes(0);

    const ready = RUNTIME_PIECE_THEMES.filter((theme) => this.isComplete(theme)).length;
    this.status = {
      phase: ready > 0 ? 'ready' : 'failed',
      ready,
      total: RUNTIME_PIECE_THEMES.length,
      error: failureCount > 0 ? `${failureCount} theme(s) could not be downloaded` : null
    };
    this.log(`Piece themes: ${ready}/${RUNTIME_PIECE_THEMES.length} runtime sets ready`);
  }

  private async processThemes(index: number): Promise<number> {
    const theme = RUNTIME_PIECE_THEMES[index];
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
    code: PieceCode
  ): Promise<Buffer> {
    const source = theme.assetSource;
    if (source.type === 'chesscom') {
      return this.fetchSizedPiece(CHESSCOM_BASE, source.slug, code);
    }
    if (source.type === 'chesscomAssets') {
      return this.fetchSizedPiece(CHESSCOM_ASSETS_BASE, source.slug, code);
    }
    if (source.type === 'chesscomTheme') {
      return this.fetchSizedPiece(CHESSCOM_THEME_BASE, source.slug, code);
    }
    const url =
      source.type === 'lichess'
        ? `${LICHESS_BASE}/${source.directory}/${code}.svg`
        : source.files[code];
    return this.fetchFile(url, theme.extension);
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
