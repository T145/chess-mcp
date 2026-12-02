import { createHash } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { FetchLike } from '../shared/fetch.js';
import { isRecord } from '../shared/guards.js';
import { LICHESS_PUZZLE_RELEASE, type PuzzleRelease } from './release.js';

const TIMEOUT_MS = 15 * 60_000;

export interface PuzzleDownloadProgress {
  readonly receivedBytes: number;
  readonly totalBytes: number;
  readonly percent: number | null;
}

export interface PuzzleInstallerOptions {
  readonly dataDir: string;
  readonly release?: PuzzleRelease;
  readonly fetchImpl?: FetchLike;
  readonly log?: (message: string) => void;
  readonly onProgress?: (progress: Readonly<PuzzleDownloadProgress>) => void;
  readonly now?: () => number;
}

interface PuzzleManifest {
  readonly sourceUrl: string;
  readonly license: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly installedAt: number;
}

/**
 * Downloads the compressed Lichess puzzle export into
 * `<data-dir>/puzzles/<release>/`. The file is streamed to a temporary path,
 * hashed while it is written, and renamed into place, so an interrupted
 * download never leaves a usable-looking partial file.
 */
export class PuzzleInstaller {
  readonly release: PuzzleRelease;
  readonly directory: string;
  readonly filePath: string;
  readonly manifestPath: string;

  private readonly fetchImpl: FetchLike;
  private readonly log: (message: string) => void;
  private readonly onProgress: ((progress: Readonly<PuzzleDownloadProgress>) => void) | undefined;
  private readonly now: () => number;

  constructor(options: Readonly<PuzzleInstallerOptions>) {
    this.release = options.release ?? LICHESS_PUZZLE_RELEASE;
    this.directory = path.join(path.resolve(options.dataDir), 'puzzles', 'lichess');
    this.filePath = path.join(this.directory, this.release.file);
    this.manifestPath = path.join(this.directory, 'install.json');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? (() => {});
    this.onProgress = options.onProgress;
    this.now = options.now ?? (() => Date.now());
  }

  /** True when a previous download finished and its size still matches. */
  isInstalled(): boolean {
    try {
      const manifest = this.readManifest();
      if (!manifest) return false;
      const stats = statSync(this.filePath);
      return stats.size === manifest.bytes && stats.size >= this.release.minBytes;
    } catch {
      return false;
    }
  }

  async install(): Promise<void> {
    mkdirSync(this.directory, { recursive: true });

    const { bytes, sha256 } = await this.download();
    this.writeManifest({
      sourceUrl: this.release.sourceUrl,
      license: this.release.license,
      bytes,
      sha256,
      installedAt: this.now()
    });

    this.log(`Puzzles: installed ${this.release.name} (${(bytes / 1_000_000).toFixed(1)} MB)`);
  }

  private readManifest(): PuzzleManifest | null {
    if (!existsSync(this.manifestPath)) return null;
    try {
      const value: unknown = JSON.parse(readFileSync(this.manifestPath, 'utf8'));
      if (!isRecord(value)) return null;
      const { bytes, sha256, installedAt } = value;
      if (
        typeof bytes !== 'number' ||
        typeof sha256 !== 'string' ||
        typeof installedAt !== 'number'
      ) {
        return null;
      }
      return {
        sourceUrl: typeof value.sourceUrl === 'string' ? value.sourceUrl : '',
        license: typeof value.license === 'string' ? value.license : '',
        bytes,
        sha256,
        installedAt
      };
    } catch {
      return null;
    }
  }

  private writeManifest(manifest: PuzzleManifest): void {
    const temporary = `${this.manifestPath}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    rmSync(this.manifestPath, { force: true });
    renameSync(temporary, this.manifestPath);
  }

  private async download(): Promise<{ bytes: number; sha256: string }> {
    const temporary = `${this.filePath}.tmp`;
    const hash = createHash('sha256');
    const onProgress = this.onProgress;
    let received = 0;

    try {
      this.log(`Puzzles: downloading ${this.release.name}…`);
      const response = await this.fetchImpl(this.release.url, {
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status} for ${this.release.name}.`);
      }

      const source = Readable.fromWeb(response.body);
      const meter = new Transform({
        transform(chunk: Readonly<Uint8Array>, _encoding, callback) {
          hash.update(chunk);
          received += chunk.length;
          onProgress?.({ receivedBytes: received, totalBytes: 0, percent: null });
          callback(null, chunk);
        }
      });

      await pipeline(source, meter, createWriteStream(temporary));

      const bytes = statSync(temporary).size;
      if (bytes < this.release.minBytes) {
        throw new Error(
          `${this.release.name} was only ${bytes} bytes; the download looks incomplete.`
        );
      }

      rmSync(this.filePath, { force: true });
      renameSync(temporary, this.filePath);
      return { bytes, sha256: hash.digest('hex') };
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}
