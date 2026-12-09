import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { Interface } from 'node:readline';

import { trackChild } from '../shared/children.js';
import { illegalPositionReason } from '../shared/moves.js';

/** A score line reported by the engine, still from the side-to-move's POV. */
export interface RawEngineLine {
  readonly multipv: number;
  readonly cp: number | null;
  readonly mate: number | null;
  readonly pv: readonly string[];
  readonly depth: number;
  readonly bound: boolean;
}

export interface PositionEval {
  readonly bestMoveUci: string | null;
  readonly lines: readonly RawEngineLine[];
  readonly depth: number;
}

export interface AnalyzeOptions {
  readonly depth: number;
  readonly multipv?: number;
  /** Upper bound for a single search, in milliseconds. */
  readonly movetimeMs?: number;
}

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

export interface EngineSessionOptions {
  readonly timeoutMs?: number;
  readonly threads?: number;
  readonly hashMb?: number;
  readonly multipv?: number;
}

const DEFAULT_TIMEOUT_MS = 20_000;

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
  private name = 'Stockfish';
  /** Drops this child from the exit-time reaper once it has exited. */
  private readonly untrack: () => void;

  private constructor(process: ChildProcessWithoutNullStreams, multipv: number) {
    this.process = process;
    this.multipv = multipv;
    // A server that exits without disposing must not leave Stockfish running.
    this.untrack = trackChild(process);
    this.readline = createInterface({ input: process.stdout });
    this.readline.on('line', (line) => { this.handleLine(line); });

    process.on('error', (error) =>{  this.failAll(error); });
    process.on('exit', (code, signal) => {
      this.untrack();
      const reason = signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`;
      this.engineFailed(new Error(`Stockfish exited (${reason}).`));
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

      this.search = { resolve, reject, lines: new Map(), timer };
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
  }

  private finishSearch(error: Readonly<Error> | null, bestMoveUci: string | null = null): void {
    const search = this.search;
    if (!search) return;
    this.search = null;
    clearTimeout(search.timer);

    if (error) {
      search.reject(error);
      return;
    }

    const lines = [...search.lines.values()].toSorted((a, b) => a.multipv - b.multipv);
    search.resolve({
      bestMoveUci,
      lines,
      depth: lines.reduce((max, line) => Math.max(max, line.depth), 0)
    });
  }

  private write(command: string): void {
    if (this.disposed || !this.process.stdin.writable) return;
    try {
      this.process.stdin.write(`${command}\n`);
    } catch {
      // The exit handler reports the process failure.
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
      const fail = (error: Readonly<Error>): void =>{  finish(error); };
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

  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.failAll(new Error('Stockfish was stopped.'));
    this.readline.close();

    try {
      this.process.stdin.write('quit\n');
    } catch {
      // Nothing left to flush.
    }

    if (this.process.exitCode === null) {
      await Promise.race([
        once(this.process, 'exit').then(() => true),
        new Promise<void>((resolve) => { setTimeout(resolve, 1_000).unref(); })
      ]);
    }
    if (this.process.exitCode === null) this.process.kill();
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

