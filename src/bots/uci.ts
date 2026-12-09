/**
 * A small UCI client for bot play.
 *
 * The server's `src/engine/uci.ts` is built for review: it always sends
 * `go depth N [movetime]` and only needs the score lines. Bots need the opposite
 * trade-off — an arbitrary `go` command (4ku only accepts `wtime`/`btime`, Maia
 * runs a single node), no PV bookkeeping — so this stays separate and leaves the
 * review path untouched.
 */
import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Interface } from 'node:readline';

import { trackChild } from '../shared/children.js';

const HANDSHAKE_TIMEOUT_MS = 60_000;
const MOVE_TIMEOUT_MS = 30_000;

export interface BotEngineOptions {
  readonly command: string;
  readonly args?: readonly string[];
  readonly uciOptions?: Readonly<Record<string, string>>;
}

interface Waiter {
  readonly predicate: (line: string) => boolean;
  readonly resolve: (line: string) => void;
  readonly reject: (error: Readonly<Error>) => void;
  readonly timer: NodeJS.Timeout;
}

export class BotEngine {
  private readonly child: ChildProcessWithoutNullStreams;
  /** Drops this child from the exit-time reaper once it has exited. */
  private readonly untrack: () => void;
  private readonly lines: Interface;
  private readonly stderrTail: string[] = [];
  private waiter: Waiter | null = null;
  private bestmove: { resolve: (uci: string) => void; timer: NodeJS.Timeout } | null = null;
  private failure: Error | null = null;
  private closed = false;
  private name = 'engine';

  private constructor(child: ChildProcessWithoutNullStreams) {
    this.child = child;
    // A server that exits without disposing must not leave a bot engine running.
    this.untrack = trackChild(child);
    this.lines = createInterface({ input: child.stdout });
    this.lines.on('line', (line) => { this.onLine(line); });
    child.stderr.on('data', (chunk: Readonly<Buffer>) => {
      // lc0 narrates net loading on stderr; keep a short tail for diagnostics.
      this.stderrTail.push(chunk.toString());
      if (this.stderrTail.length > 8) this.stderrTail.shift();
    });
    child.on('error', (error) => { this.fail(error); });
    child.on('exit', (code, signal) => {
      this.untrack();
      this.fail(new Error(`Engine exited (${signal ?? `code ${code ?? 'unknown'}`}).`));
    });
  }

  static async start(options: Readonly<BotEngineOptions>): Promise<BotEngine> {
    const child = spawn(options.command, [...(options.args ?? [])], {
      stdio: 'pipe',
      windowsHide: true
    });
    const engine = new BotEngine(child);

    try {
      const uciok = engine.waitFor((line) => line === 'uciok', HANDSHAKE_TIMEOUT_MS, 'uciok');
      engine.send('uci');
      await uciok;

      for (const [name, value] of Object.entries(options.uciOptions ?? {})) {
        engine.send(`setoption name ${name} value ${value}`);
      }
      await engine.newGame();
      return engine;
    } catch (error) {
      await engine.dispose();
      throw error;
    }
  }

  get engineName(): string {
    return this.name;
  }

  /** Reset the hash/state between games of a match. */
  async newGame(): Promise<void> {
    const ready = this.waitFor((line) => line === 'readyok', HANDSHAKE_TIMEOUT_MS, 'readyok');
    this.send('ucinewgame');
    this.send('isready');
    await ready;
  }

  /** Analyse `fen` with an explicit `go` argument list and return the best move. */
  move(fen: string, go: readonly string[], timeoutMs = MOVE_TIMEOUT_MS): Promise<string> {
    if (this.failure) throw this.failure;

    const move = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.bestmove = null;
        this.send('stop');
        reject(new Error(`${this.name} did not move within ${timeoutMs} ms.`));
      }, timeoutMs);
      this.bestmove = {
        resolve: (uci) => {
          clearTimeout(timer);
          resolve(uci);
        },
        timer
      };
    });

    this.send(`position fen ${fen}`);
    this.send(`go ${go.join(' ')}`);
    return move;
  }

  async dispose(): Promise<void> {
    if (this.closed) return;
    this.closed = true;

    this.send('quit');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1_000);
      timer.unref();
      this.child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });

    if (this.child.exitCode === null) this.child.kill();
    this.untrack();
    this.lines.close();
  }

  private onLine(line: string): void {
    if (line.startsWith('id name ')) {
      this.name = line.slice('id name '.length).trim();
    }

    if (line.startsWith('bestmove ')) {
      const uci = line.split(/\s+/u)[1];
      const pending = this.bestmove;
      this.bestmove = null;
      if (pending) clearTimeout(pending.timer);
      pending?.resolve(uci && uci !== '(none)' ? uci : '');
      return;
    }

    const waiter = this.waiter;
    if (waiter && waiter.predicate(line)) {
      clearTimeout(waiter.timer);
      this.waiter = null;
      waiter.resolve(line);
    }
  }

  private send(command: string): void {
    if (this.closed || !this.child.stdin.writable) return;
    try {
      this.child.stdin.write(`${command}\n`);
    } catch {
      // The exit handler reports the process failure.
    }
  }

  private waitFor(
    predicate: (line: string) => boolean,
    timeoutMs: number,
    label: string
  ): Promise<string> {
    if (this.failure) return Promise.reject(this.failure);

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new Error(`${this.describe()} did not send ${label} within ${timeoutMs} ms.`));
      }, timeoutMs);
      this.waiter = { predicate, resolve, reject, timer };
    });
  }

  private fail(error: Readonly<Error>): void {
    if (this.failure) return;
    this.failure = new Error(`${this.describe()} failed: ${error.message}`);

    const waiter = this.waiter;
    this.waiter = null;
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.reject(this.failure);
    }

    const pending = this.bestmove;
    this.bestmove = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.resolve('');
    }
  }

  private describe(): string {
    const tail = this.stderrTail.join('').trim();
    return tail.length > 0 ? `${this.name} (${tail.slice(-300)})` : this.name;
  }
}
