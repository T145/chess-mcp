import { availableParallelism } from 'node:os';

import type { EngineStatus } from '../shared/protocol.js';
import { EngineInstaller } from './install.js';
import type { InstallProgress } from './install.js';
import { engineCandidates } from './locate.js';
import { ENGINE_RELEASE } from './releases.js';
import { UciEngine, probeEngine } from './uci.js';
import type { EngineSession } from './uci.js';

/** Most cores a search may use: enough to deepen a live board, without owning the PC. */
const MAX_THREADS = 4;
/** Transposition table size for the shared session, in MiB. */
const HASH_MB = 128;

/**
 * Search threads for the shared session. Each deeper move multiplies the work,
 * so splitting it over a few cores is what keeps the live analysis climbing
 * while a review or a classification search also wants a turn.
 */
function defaultThreads(): number {
  return Math.max(1, Math.min(MAX_THREADS, availableParallelism() - 1));
}

interface EngineManagerOptions {
  readonly dataDir: string | null;
  readonly explicitPath?: string | null;
  /** Download the managed Stockfish release when no local engine is found. */
  readonly autoInstall?: boolean;
  /** Analysis depth reported in the UI/API. */
  readonly depth?: number;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly home?: string;
  readonly log?: (message: string) => void;
  readonly probe?: (command: string) => Promise<{ readonly name: string } | null>;
  readonly createSession?: (command: string) => Promise<EngineSession>;
  readonly installer?: Pick<
    EngineInstaller,
    'asset' | 'targetPath' | 'isInstalled' | 'install'
  > | null;
  /** Called when a managed Stockfish install begins, e.g. to warm piece-theme and board assets. */
  readonly onInstallStart?: () => void | Promise<void>;
  /** Tests pass false and call start() themselves. */
  readonly autoStart?: boolean;
}

function initialState(depth: number): EngineStatus {
  return {
    phase: 'unavailable',
    name: null,
    version: null,
    path: null,
    managed: false,
    depth,
    download: null,
    error: null
  };
}

/**
 * Owns engine discovery, the optional automatic download, and the single live
 * UCI session. Review jobs wait on {@link waitForEngine} while an install runs.
 */
export class EngineManager {
  private readonly depth: number;
  private readonly autoInstall: boolean;
  private readonly candidates: string[];
  private readonly probe: (command: string) => Promise<{ name: string } | null>;
  private readonly createSession: (command: string) => Promise<EngineSession>;
  private readonly installer: Pick<
    EngineInstaller,
    'asset' | 'targetPath' | 'isInstalled' | 'install'
  > | null;
  private readonly onInstallStart: (() => void | Promise<void>) | undefined;
  private readonly log: (message: string) => void;
  private readonly listeners = new Set<(status: Readonly<EngineStatus>) => void>();
  private state: EngineStatus;
  private session: EngineSession | null = null;
  private resolution: Promise<EngineSession | null> = Promise.resolve(null);
  private recovery: Promise<EngineSession | null> | null = null;
  private started = false;
  private installRequested = false;
  private disposed = false;
  private lastPercent = -1;

  constructor(options: EngineManagerOptions) {
    this.depth = options.depth ?? 14;
    this.autoInstall = options.autoInstall ?? true;
    this.log = options.log ?? (() => {});
    this.state = initialState(this.depth);
    this.probe = options.probe ?? ((command) => probeEngine(command));
    this.createSession =
      options.createSession ??
      ((command) => UciEngine.start(command, { threads: defaultThreads(), hashMb: HASH_MB }));
    this.onInstallStart = options.onInstallStart;

    this.candidates = engineCandidates({
      explicitPath: options.explicitPath ?? null,
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(options.home ? { home: options.home } : {})
    });

    this.installer =
      options.installer ??
      (options.dataDir
        ? new EngineInstaller({
            dataDir: options.dataDir,
            ...(options.platform ? { platform: options.platform } : {}),
            ...(options.arch ? { arch: options.arch } : {}),
            log: this.log,
            onProgress: (progress) => {
              this.updateDownload(progress);
            }
          })
        : null);

    if (options.autoStart !== false) this.start();
  }

  status(): EngineStatus {
    // A session that exited while the state still says "available" would look
    // healthy until the next search failed, so report the death here.
    const state: EngineStatus =
      !this.disposed && this.session !== null && !this.session.alive
        ? {
            ...this.state,
            phase: 'failed',
            error: 'Stockfish exited. The next analysis resolves a new engine.'
          }
        : this.state;
    return { ...state, ...(state.download ? { download: { ...state.download } } : {}) };
  }

  subscribe(listener: (status: Readonly<EngineStatus>) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Begin discovery/downloading. Safe to call repeatedly. */
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.resolution = this.resolve();
    void this.resolution;
  }

  /** Wait for an engine, including any in-flight automatic download. */
  async waitForEngine(): Promise<EngineSession> {
    this.start();
    const session = await this.resolution;
    if (session?.alive) return session;
    // The process exited under us (a position it refused, an OOM kill, a signal):
    // resolve a replacement so one crash costs one search, not the rest of the run.
    if (session) {
      const revived = await this.revive();
      if (revived?.alive) return revived;
    }
    throw new Error(this.state.error ?? 'Stockfish is not available.');
  }

  /**
   * Resolve a new session after the current one died. Concurrent callers share
   * one promise, so a burst of requests spawns at most one replacement engine.
   */
  private revive(): Promise<EngineSession | null> {
    if (this.disposed) return Promise.resolve(null);
    if (this.recovery) return this.recovery;
    this.log('Engine session exited; resolving a replacement.');
    this.session = null;
    this.started = true;
    this.resolution = this.resolve();
    this.recovery = this.resolution.finally(() => {
      this.recovery = null;
    });
    return this.recovery;
  }

  /** Retry discovery (and the download, if one is configured). */
  retry(): void {
    if (this.disposed || this.state.phase === 'installing') return;
    this.installRequested = true;
    void this.session?.dispose();
    this.session = null;
    // A manual retry supersedes any automatic revive still in flight.
    this.recovery = null;
    this.started = false;
    this.lastPercent = -1;
    this.state = {
      ...initialState(this.depth),
      phase: this.installer ? 'installing' : 'unavailable',
      version: this.installer ? ENGINE_RELEASE.name : null
    };
    this.notify();
    this.start();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.clear();
    const session = this.session;
    this.session = null;
    await session?.dispose();
  }

  private async resolve(): Promise<EngineSession | null> {
    try {
      for (const candidate of this.candidates) {
        // oxlint-disable-next-line no-await-in-loop -- probing spawns processes; do it one at a time
        const probed = await this.probe(candidate);
        // oxlint-disable-next-line no-await-in-loop -- candidates are probed one at a time
        if (probed) return await this.activate(candidate, probed.name, false);
      }

      if (this.installer) {
        const installed = await this.installer.isInstalled();
        if (installed) {
          this.log(`Engine found: ${installed.name} (managed)`);
          return await this.activate(this.installer.targetPath, installed.name, true);
        }

        if (this.autoInstall || this.installRequested) {
          this.lastPercent = -1;
          this.update({
            phase: 'installing',
            version: ENGINE_RELEASE.name,
            download: {
              receivedBytes: 0,
              totalBytes: this.installer.asset?.bytes ?? 0,
              percent: null
            },
            error: null
          });
          const hook = (async () => {
            try {
              await this.onInstallStart?.();
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              this.log(`Install hook failed: ${message}`);
            }
          })();
          const result = await this.installer.install();
          void hook;
          return await this.activate(result.path, result.name, true);
        }
      }

      const message = this.installer
        ? `Stockfish was not found. Use --engine <path> or restart with downloads enabled to install ${ENGINE_RELEASE.name}.`
        : 'Stockfish was not found. Install it and start the server with --engine <path>.';
      this.update({ phase: 'unavailable', error: message, download: null });
      this.log(message);
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.update({ phase: 'failed', error: message, download: null });
      this.log(`Engine setup failed: ${message}`);
      return null;
    }
  }

  private async activate(
    command: string,
    probedName: string,
    managed: boolean
  ): Promise<EngineSession> {
    if (this.disposed) throw new Error('Engine manager is shut down.');
    if (this.session) {
      const previous = this.session;
      this.session = null;
      await previous.dispose();
    }

    const session = await this.createSession(command);
    this.session = session;
    this.update({
      phase: 'available',
      name: session.engineName || probedName,
      version: managed ? ENGINE_RELEASE.name : null,
      path: command,
      managed,
      download: null,
      error: null
    });
    this.log(`Engine ready: ${session.engineName || probedName} at ${command}`);
    return session;
  }

  private updateDownload(progress: Readonly<InstallProgress>): void {
    const percent = progress.percent;
    if (percent !== null && percent < 100 && percent - this.lastPercent < 1) return;
    this.lastPercent = percent ?? this.lastPercent;
    this.update({
      phase: 'installing',
      version: ENGINE_RELEASE.name,
      managed: true,
      download: {
        receivedBytes: progress.receivedBytes,
        totalBytes: progress.totalBytes,
        percent
      }
    });
  }

  private update(patch: Readonly<Partial<EngineStatus>>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  private notify(): void {
    const status = this.status();
    for (const listener of this.listeners) {
      try {
        listener(status);
      } catch (error) {
        this.log(
          `Engine listener failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  }
}
