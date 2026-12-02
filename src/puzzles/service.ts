import { UserError } from '../errors.js';
import type { FetchLike } from '../shared/fetch.js';
import type {
  PuzzleAttemptResult,
  PuzzleProgress,
  PuzzleQuery,
  PuzzleSource,
  PuzzleStatus,
  PuzzleView
} from '../shared/puzzles.js';
import { attemptPuzzle, puzzleView, type StoredPuzzle } from './core.js';
import { importLichessPuzzles } from './import.js';
import { PuzzleInstaller, type PuzzleInstallerOptions } from './install.js';
import type { PuzzleRelease } from './release.js';
import { PuzzleStorage } from './storage.js';

/** Minimal installer surface the service needs (easy to fake in tests). */
export interface PuzzleInstallerLike {
  readonly release: PuzzleRelease;
  readonly filePath: string;
  isInstalled(): boolean;
  install(): Promise<void>;
}

/** Minimal storage surface the service needs (easy to fake in tests). */
export interface PuzzleStorageLike {
  count(): number;
  next(query?: Readonly<PuzzleQuery>): StoredPuzzle | null;
  get(id: string): StoredPuzzle | null;
  insertMany(puzzles: readonly StoredPuzzle[]): void;
  clearSource(source: string): void;
  close(): void;
}

export interface PuzzleServiceOptions {
  readonly dataDir: string;
  /** False when automatic downloads are disabled. */
  readonly enabled?: boolean;
  readonly fetchImpl?: FetchLike;
  readonly installer?: PuzzleInstallerLike;
  readonly storage?: PuzzleStorageLike;
  readonly log?: (message: string) => void;
}

/**
 * Owns the local puzzle index: downloads the Lichess export on first boot,
 * streams a sample into SQLite, and serves safe puzzle views plus server-side
 * solution checking. The solution never leaves the server.
 */
export class PuzzleService {
  private readonly installer: PuzzleInstallerLike;
  private readonly storage: PuzzleStorageLike;
  private readonly enabled: boolean;
  private readonly log: (message: string) => void;
  private readonly source: PuzzleSource;
  private status: PuzzleStatus;
  private progress: PuzzleProgress | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(options: Readonly<PuzzleServiceOptions>) {
    this.enabled = options.enabled ?? true;
    this.log = options.log ?? (() => {});

    const installerOptions: PuzzleInstallerOptions = {
      dataDir: options.dataDir,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      log: this.log,
      onProgress: (progress) => {
        this.progress = {
          receivedBytes: progress.receivedBytes,
          totalBytes: progress.totalBytes,
          percent: progress.percent,
          rows: this.progress?.rows ?? 0
        };
        if (this.status.phase === 'downloading') {
          this.status = { ...this.status, progress: this.progress };
        }
      }
    };
    this.installer = options.installer ?? new PuzzleInstaller(installerOptions);
    this.storage = options.storage ?? new PuzzleStorage(options.dataDir);

    const release = this.installer.release;
    this.source = {
      name: release.name,
      license: release.license,
      licenseUrl: release.licenseUrl,
      sourceUrl: release.sourceUrl
    };

    const count = this.storage.count();
    this.status = {
      phase: count > 0 ? 'ready' : this.enabled ? 'idle' : 'disabled',
      count,
      source: this.source,
      error: null,
      progress: null
    };
  }

  statusInfo(): PuzzleStatus {
    return {
      ...this.status,
      source: this.status.source ? { ...this.status.source } : null,
      progress: this.status.progress ? { ...this.status.progress } : null
    };
  }

  count(): number {
    return this.storage.count();
  }

  /** Download/import the puzzles when needed. Safe to call repeatedly. */
  ensure(): Promise<void> {
    if (this.status.phase === 'ready' || this.status.phase === 'disabled') {
      return Promise.resolve();
    }
    if (this.inFlight) return this.inFlight;

    this.inFlight = this.load().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** Retry after a failure (used by the API's install endpoint). */
  retry(): void {
    if (!this.enabled || this.inFlight) return;
    this.storage.clearSource('lichess');
    this.progress = null;
    this.status = {
      phase: 'idle',
      count: this.storage.count(),
      source: this.source,
      error: null,
      progress: null
    };
    void this.ensure();
  }

  /** A random puzzle matching the filters, or null before the index is ready. */
  next(query: Readonly<PuzzleQuery> = {}): PuzzleView | null {
    if (this.status.phase !== 'ready') return null;
    const puzzle = this.storage.next(query);
    return puzzle ? puzzleView(puzzle) : null;
  }

  /** Validate a solver move against the stored solution. */
  attempt(id: string, move: string, step: number): PuzzleAttemptResult {
    const puzzle = this.storage.get(id);
    if (!puzzle) throw new UserError(`Puzzle not found: ${id}.`);
    try {
      return attemptPuzzle(puzzle, move, step);
    } catch (error) {
      if (error instanceof RangeError) throw new UserError(error.message);
      throw error;
    }
  }

  dispose(): void {
    if (this.inFlight) {
      // Do not close the database while an import is still writing to it.
      void this.inFlight.finally(() => {
        this.storage.close();
      });
      return;
    }
    this.storage.close();
  }

  private async load(): Promise<void> {
    this.status = { ...this.status, phase: 'downloading', error: null, progress: this.progress };

    try {
      if (!this.installer.isInstalled()) {
        await this.installer.install();
      }

      this.status = { ...this.status, phase: 'importing', progress: this.progress };
      this.storage.clearSource('lichess');
      const count = await importLichessPuzzles({
        file: this.installer.filePath,
        storage: this.storage,
        log: this.log,
        onProgress: (progress) => {
          this.progress = {
            receivedBytes: this.progress?.receivedBytes ?? 0,
            totalBytes: this.progress?.totalBytes ?? 0,
            percent: this.progress?.percent ?? null,
            rows: progress.rows
          };
          this.status = { ...this.status, progress: this.progress };
        }
      });

      this.progress = null;
      this.status = { phase: 'ready', count, source: this.source, error: null, progress: null };
      this.log(`Puzzles: ${count} puzzles ready`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.status = {
        phase: 'failed',
        count: this.storage.count(),
        source: this.source,
        error: message,
        progress: null
      };
      this.log(`Puzzles setup failed: ${message}`);
    }
  }
}
