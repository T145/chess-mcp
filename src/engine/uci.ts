import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { Interface } from 'node:readline';

import type { PositionEval, RawEngineLine } from '../shared/analysis.js';
import { trackChild } from '../shared/children.js';
import { illegalPositionReason } from '../shared/moves.js';

export type { PositionEval, RawEngineLine } from '../shared/analysis.js';

/** How often a running search reports its latest lines to `onUpdate`. */
const PROGRESS_INTERVAL_MS = 120;

export interface AnalyzeOptions {
  readonly depth: number;
  readonly multipv?: number;
  /** Upper bound for a single search, in milliseconds. */
  readonly movetimeMs?: number;
  /**
   * Called with the best lines found so far as the search deepens, at most
   * once per {@link PROGRESS_INTERVAL_MS}. Lets the board deepen live.
   */
  readonly onUpdate?: (result: PositionEval) => void;
  /**
   * Aborting stops the search: `stop` goes to the engine and the promise
   * resolves with the lines gathered so far instead of rejecting.
   */
  readonly signal?: AbortSignal;
}

const EMPTY_EVAL: PositionEval = { bestMoveUci: null, lines: [], depth: 0 };

export interface EngineSession {
  readonly engineName: string;
  /**
   * False once the underlying process has exited. A session never comes back to
   * life, so {@link EngineManager} swaps in a fresh one for the next search.
   */
  readonly alive: boolean;
  analyze(fen: string, options: Readonly<AnalyzeOptions>): Promise<PositionEval>;
  dispose(): Promise<void>;
}

interface EngineSessionOptions {
  readonly timeoutMs?: number;
  readonly threads?: number;
  readonly hashMb?: number;
  readonly multipv?: number;
}

const DEFAULT_TIMEOUT_MS = 20_000;
/** How long an engine gets to honour `quit` before it is killed. */
const QUIT_GRACE_MS = 1_000;

interface ParsedInfo {
  readonly multipv: number;
  readonly cp: number | null;
  readonly mate: number | null;
  readonly pv: readonly string[];
  readonly depth: number;
  readonly bound: boolean;
}

/** Parse an engine `info` line, returning null for lines without a score. */
export function parseInfoLine(line: string): ParsedInfo | null {
  if (!line.startsWith('info ')) return null;

  const tokens = line.trim().split(/\s+/u);
  let depth = 0;
  let multipv = 1;
  let pv: string[] = [];
  let bound = false;
  let scoreType: 'cp' | 'mate' | null = null;
  let scoreValue = 0;

  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) continue;
    switch (token) {
      case 'depth': {
        depth = Number(tokens[index + 1] ?? 0);
        index += 1;
        break;
      }
      case 'multipv': {
        multipv = Number(tokens[index + 1] ?? 1);
        index += 1;
        break;
      }
      case 'score': {
        const type = tokens[index + 1];
        const value = Number(tokens[index + 2] ?? 0);
        if (type === 'cp' || type === 'mate') {
          scoreType = type;
          scoreValue = value;
        }
        index += 2;
        break;
      }
      case 'lowerbound':
      case 'upperbound': {
        bound = true;
        break;
      }
      case 'pv': {
        pv = tokens.slice(index + 1);
        index = tokens.length;
        break;
      }
      default:
        break;
    }
  }

  if (scoreType === null || !Number.isFinite(scoreValue)) return null;

  return {
    depth: Number.isFinite(depth) ? depth : 0,
    multipv: Number.isFinite(multipv) && multipv > 0 ? multipv : 1,
    cp: scoreType === 'cp' ? scoreValue : null,
    mate: scoreType === 'mate' ? scoreValue : null,
    pv,
    bound
  };
}

/** Parse a `bestmove` line, returning the UCI move or null. */
export function parseBestMove(line: string): string | null {
  const match = /^bestmove\s+(\S+)/u.exec(line.trim());
  const move = match?.[1];
  return move && move !== '(none)' ? move : null;
}

/**
 * Refuse a position Stockfish would die on. It exits with code 1 on a FEN it
 * rejects ("More than 32 pieces on the board", "King can be captured") and that
 * exit tears down the shared session, so nothing is written to the engine until
 * the position is known to be playable.
 */
export function assertSearchableFen(fen: string): void {
  const reason = illegalPositionReason(fen);
  if (reason) throw new Error(`Refusing to search ${fen}: ${reason}.`);
}

interface SearchState {
  resolve: (result: PositionEval) => void;
  reject: (error: Readonly<Error>) => void;
  lines: Map<number, RawEngineLine>;
  timer: NodeJS.Timeout;
  onUpdate: ((result: PositionEval) => void) | undefined;
  /** When the search last reported progress, in epoch ms. */
  lastPublishAt: number;
  /** Removes the abort listener when the search settles. */
  cleanup: () => void;
}

/**
 * Minimal UCI client for a Stockfish process. One engine instance runs one
 * search at a time; callers are serialized internally.
 */
export class UciEngine implements EngineSession {
  private readonly process: ChildProcessWithoutNullStreams;
  private readonly readline: Interface;
  private readonly lineListeners = new Set<(line: string) => void>();
  private readonly waiters = new Set<(error: Readonly<Error>) => void>();
  private readonly chain: { current: Promise<unknown> } = { current: Promise.resolve() };
  private search: SearchState | null = null;
  private multipv: number;
  private disposed = false;
  private teardown: Promise<void> | null = null;
  private name = 'Stockfish';
  /** Drops this child from the exit-time reaper once it has exited. */
  private readonly untrack: () => void;

  private constructor(process: ChildProcessWithoutNullStreams, multipv: number) {
    this.process = process;
    this.multipv = multipv;
    // A server that exits without disposing must not leave Stockfish running.
    this.untrack = trackChild(process);
    this.readline = createInterface({ input: process.stdout });
    this.readline.on('line', (line) => {
      this.handleLine(line);
    });

    process.on('error', (error) => {
      this.failAll(error);
    });
    process.on('exit', (code, signal) => {
      this.untrack();
      const reason = signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`;
      this.engineFailed(new Error(`Stockfish exited (${reason}).`));
    });
    /**
     * A write that lands after the child closed its pipe fails with `EPIPE`, and
     * Node reports a failed stream write with an `'error'` event instead of
     * throwing from `write()` — where `try`/`catch` could see it. Left unhandled
     * that event is an uncaught exception, and it is exactly what a Ctrl+C
     * produces: the signal reaches the engine as well as the server, so the
     * engine is often gone before shutdown says `quit`.
     *
     * The failure is not noise to discard, it is the engine's death: recording it
     * as one rejects the searches and waits that were queued behind the write, so
     * the caller gets a cause instead of a timeout, and the manager spawns a
     * replacement for the next search.
     */
    process.stdin.on('error', (error) => {
      this.pipeFailed(error);
    });
  }

  static async start(
    command: string,
    options: Readonly<EngineSessionOptions> = {}
  ): Promise<UciEngine> {
    const process = spawn(command, [], { stdio: 'pipe', windowsHide: true });
    const multipv = options.multipv ?? 1;
    const engine = new UciEngine(process, multipv);
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    try {
      engine.write('uci');
      await engine.waitForLine((line) => line === 'uciok', timeoutMs);
      engine.write(`setoption name Threads value ${options.threads ?? 1}`);
      engine.write(`setoption name Hash value ${options.hashMb ?? 64}`);
      engine.write(`setoption name MultiPV value ${multipv}`);
      engine.write('ucinewgame');
      engine.write('isready');
      await engine.waitForLine((line) => line === 'readyok', timeoutMs);
      return engine;
    } catch (error) {
      await engine.dispose();
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  get engineName(): string {
    return this.name;
  }

  get alive(): boolean {
    return !this.disposed && this.process.exitCode === null;
  }

  analyze(fen: string, options: Readonly<AnalyzeOptions>): Promise<PositionEval> {
    const run = this.chain.current.then(() => this.runSearch(fen, options));
    this.chain.current = run.catch(() => {});
    return run;
  }

  private runSearch(fen: string, options: Readonly<AnalyzeOptions>): Promise<PositionEval> {
    if (this.disposed) return Promise.reject(new Error('Stockfish is not running.'));
    // Thrown before anything is written, so a rejected position costs a failed
    // search and not the process: the caller still has a working session.
    assertSearchableFen(fen);
    // A search cancelled while it waited its turn never touches the engine.
    if (options.signal?.aborted === true) return Promise.resolve(EMPTY_EVAL);

    const multipv = options.multipv ?? this.multipv;
    if (multipv !== this.multipv) {
      this.multipv = multipv;
      this.write(`setoption name MultiPV value ${multipv}`);
    }

    return new Promise<PositionEval>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.write('stop');
        this.finishSearch(new Error(`Engine search exceeded ${options.movetimeMs ?? 30_000} ms.`));
      }, options.movetimeMs ?? 30_000);

      const signal = options.signal;
      const onAbort = (): void => {
        this.write('stop');
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      this.search = {
        resolve,
        reject,
        lines: new Map(),
        timer,
        onUpdate: options.onUpdate,
        lastPublishAt: 0,
        cleanup: () => {
          signal?.removeEventListener('abort', onAbort);
        }
      };
      this.write(`position fen ${fen}`);
      const movetime = options.movetimeMs ? ` movetime ${options.movetimeMs}` : '';
      this.write(`go depth ${options.depth}${movetime}`);
    });
  }

  private handleLine(line: string): void {
    if (line.startsWith('id name ')) {
      this.name = line.slice('id name '.length).trim();
    }

    for (const listener of this.lineListeners) listener(line);

    if (line.startsWith('bestmove ')) {
      this.finishSearch(null, parseBestMove(line));
      return;
    }

    const info = parseInfoLine(line);
    if (!info || !this.search || info.bound || info.pv.length === 0) return;

    this.search.lines.set(info.multipv, {
      multipv: info.multipv,
      cp: info.cp,
      mate: info.mate,
      pv: info.pv,
      depth: info.depth,
      bound: info.bound
    });
    this.publishProgress();
  }

  /** Report the current lines to `onUpdate`, at most once per interval. */
  private publishProgress(): void {
    const search = this.search;
    const onUpdate = search?.onUpdate;
    if (!search || !onUpdate) return;
    const now = Date.now();
    if (now - search.lastPublishAt < PROGRESS_INTERVAL_MS) return;
    search.lastPublishAt = now;
    onUpdate(this.snapshot(search.lines));
  }

  /** The lines gathered so far, ordered by MultiPV rank, with their depth. */
  private snapshot(lines: ReadonlyMap<number, RawEngineLine>): PositionEval {
    const ordered = [...lines.values()].toSorted((a, b) => a.multipv - b.multipv);
    return {
      bestMoveUci: ordered[0]?.pv[0] ?? null,
      lines: ordered,
      depth: ordered.reduce((max, line) => Math.max(max, line.depth), 0)
    };
  }

  private finishSearch(error: Readonly<Error> | null, bestMoveUci: string | null = null): void {
    const search = this.search;
    if (!search) return;
    this.search = null;
    clearTimeout(search.timer);
    search.cleanup();

    if (error) {
      search.reject(error);
      return;
    }

    const result = this.snapshot(search.lines);
    search.resolve({
      bestMoveUci: bestMoveUci ?? result.bestMoveUci,
      lines: result.lines,
      depth: result.depth
    });
  }

  private write(command: string): void {
    if (this.disposed) return;
    this.send(command);
  }

  /**
   * Write to the engine. The stream's own state is only a hint — the child can
   * close its pipe between the check and the write — so a failure that slips
   * through arrives on the stdin `'error'` listener as {@link pipeFailed}.
   */
  private send(command: string): void {
    const stdin = this.process.stdin;
    if (stdin.destroyed || !stdin.writable) return;
    try {
      stdin.write(`${command}\n`);
    } catch {
      // A synchronous failure means the same thing the event does: the engine is
      // gone, and `pipeFailed` is where that is recorded.
    }
  }

  private waitForLine(predicate: (line: string) => boolean, timeoutMs: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Readonly<Error>, line?: string): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.lineListeners.delete(listener);
        this.waiters.delete(fail);
        if (error) reject(error);
        else resolve(line ?? '');
      };
      const listener = (line: string): void => {
        if (predicate(line)) finish(undefined, line);
      };
      const fail = (error: Readonly<Error>): void => {
        finish(error);
      };
      const timer = setTimeout(() => {
        finish(new Error(`Stockfish did not respond within ${timeoutMs} ms.`));
      }, timeoutMs);

      this.lineListeners.add(listener);
      this.waiters.add(fail);
    });
  }

  private failAll(error: Readonly<Error>): void {
    for (const fail of this.waiters) fail(error);
    this.finishSearch(error);
  }

  /** An unexpected exit invalidates the engine for all future searches. */
  private engineFailed(error: Readonly<Error>): void {
    if (this.disposed) return;
    this.disposed = true;
    this.failAll(error);
  }

  /**
   * The engine's stdin pipe broke: it is no longer accepting commands. That is the
   * engine's death, whether or not the process has been reaped yet, so it is
   * recorded as one — and the process is stopped, since a session nobody can
   * command would otherwise hold its core until the next search failed.
   */
  private pipeFailed(error: Readonly<Error>): void {
    // Our end of the pipe died with the engine's: close it, so every later write
    // is a no-op instead of a second failure.
    this.process.stdin.destroy();
    // During a shutdown this is the expected order of events, and `dispose`
    // finishes the job.
    if (this.disposed) return;
    this.engineFailed(new Error(`Stockfish stopped accepting commands (${error.message}).`));
    if (this.process.exitCode === null && this.process.signalCode === null) {
      this.process.kill();
    }
  }

  /** Stop the engine. Idempotent: concurrent callers await the same teardown. */
  dispose(): Promise<void> {
    this.teardown ??= this.stop();
    return this.teardown;
  }

  private async stop(): Promise<void> {
    const running = this.process.exitCode === null && this.process.signalCode === null;
    // `quit` is a courtesy to an engine that is still there to read it. Writing to
    // one that already exited just fails on a closed pipe, and that is the case
    // Ctrl+C leaves behind: the signal reaches the whole foreground process group,
    // so the engine goes first.
    if (running) this.send('quit');
    this.disposed = true;
    this.failAll(new Error('Stockfish was stopped.'));
    this.readline.close();

    if (running) {
      await Promise.race([
        // A failed spawn rejects the wait; the exit code answers either way, and
        // the `kill` below closes the loop.
        once(this.process, 'exit').catch(() => {}),
        new Promise<void>((resolve) => {
          setTimeout(resolve, QUIT_GRACE_MS).unref();
        })
      ]);
    }
    if (this.process.exitCode === null && this.process.signalCode === null) {
      this.process.kill();
    }
    // Closing our end is what makes a UCI engine that ignored both `quit` and the
    // signal exit, and it keeps a late write off a pipe nobody is reading.
    this.process.stdin.destroy();
    this.untrack();
  }
}

/** Spawn a UCI engine just long enough to confirm it works. */
export async function probeEngine(
  command: string,
  timeoutMs = 10_000
): Promise<{ name: string } | null> {
  try {
    const engine = await UciEngine.start(command, { timeoutMs });
    const name = engine.engineName;
    await engine.dispose();
    return { name };
  } catch {
    return null;
  }
}
