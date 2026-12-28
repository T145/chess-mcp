import { UserError } from '../errors.js';
import type { EngineStatus } from '../shared/protocol.js';
import type { EngineSession } from './uci.js';

/** The slice of EngineManager an analysis caller needs (easy to fake in tests). */
export interface EngineSource {
  status(): EngineStatus;
  waitForEngine(): Promise<EngineSession>;
}

/**
 * Wait up to `waitSeconds` for a ready engine session. During the first-run
 * download there is no session yet, so the caller gets an actionable message
 * instead of a request that hangs until the download finishes.
 */
export async function awaitEngine(
  engine: Readonly<EngineSource>,
  waitSeconds: number
): Promise<EngineSession> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timerId = setTimeout(() => {
      resolve(null);
    }, waitSeconds * 1_000);
  });
  let session: EngineSession | null;
  try {
    session = await Promise.race([engine.waitForEngine(), timeout]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new UserError(`Stockfish is not available: ${message}`);
  } finally {
    clearTimeout(timerId);
  }
  if (session === null) {
    const status = engine.status();
    throw new UserError(
      status.phase === 'installing'
        ? `Stockfish is still installing (${status.download?.percent ?? 0}%). Retry in a moment.`
        : `Stockfish is not ready (${status.phase}): ${status.error ?? 'no engine configured'}.`
    );
  }
  return session;
}
