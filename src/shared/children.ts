/**
 * Last-resort reaper for child processes.
 *
 * Engines are children of the server: Stockfish for review and course authoring,
 * and one UCI binary per bot seat. The graceful path (`shutdown()` →
 * `engine.dispose()` / `bots.dispose()`) asks each of them to quit, but that path
 * is skipped whenever the process ends without it — `process.exit(1)` on a busy
 * port, an uncaught exception, or a throw inside shutdown itself. An engine that
 * outlives the server keeps a core busy until someone notices it.
 *
 * Tracking and the exit hook are synchronous on purpose: no asynchronous work
 * runs once `process.exit()` has been called, so there is nothing to await.
 *
 * A signal that skips JavaScript entirely (`SIGKILL`) cannot be caught here. What
 * saves those cases is the pipe: a killed parent closes the child's stdin, and a
 * UCI engine exits on EOF.
 */

/**
 * The part of a spawned process the reaper needs: narrowing the parameter keeps
 * this module free of stream bookkeeping, and a `ChildProcess` already satisfies
 * it.
 */
export interface ReapableChild {
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  kill(signal?: NodeJS.Signals | number): boolean;
}

const tracked = new Set<ReapableChild>();

let exitHookInstalled = false;

function installExitHook(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.on('exit', () => {
    killTrackedChildren();
  });
}

/**
 * Register a child so it is killed if the server exits without disposing it.
 * Returns the untrack function, to call once the child has exited or been
 * disposed: a finished child stays in the set until then.
 */
export function trackChild(child: ReapableChild): () => void {
  installExitHook();
  tracked.add(child);
  return () => {
    tracked.delete(child);
  };
}

/**
 * Kill every tracked child immediately. Safe to call repeatedly and from an
 * `exit` listener, where only synchronous calls are honoured.
 */
export function killTrackedChildren(): number {
  let killed = 0;
  for (const child of tracked) {
    tracked.delete(child);
    if (child.exitCode !== null || child.signalCode !== null) continue;
    try {
      child.kill('SIGKILL');
      killed += 1;
    } catch {
      // Already gone, or not ours to kill: there is nothing left to try here.
    }
  }
  return killed;
}

/** Children still tracked. Exposed for tests. */
export function trackedChildCount(): number {
  return tracked.size;
}
