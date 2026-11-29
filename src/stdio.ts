import { serveStdio } from '@modelcontextprotocol/server/stdio';
import type { Transport } from '@modelcontextprotocol/server';

import { createMcpServer } from './mcp.js';
import type { ProfileRoutes } from './profiles/store.js';
import type { ReviewRoutes } from './review/service.js';
import type { GameStore } from './store.js';

export interface StdioMcpOptions {
  readonly store: Readonly<GameStore>;
  readonly review?: ReviewRoutes | null;
  readonly profiles?: Readonly<ProfileRoutes> | null;
  /** Out-of-band transport errors (reporting only; never written to the stream). */
  readonly onError?: (error: Readonly<Error>) => void;
  /** Override the transport; defaults to the process's stdin/stdout. Used by tests. */
  readonly transport?: Readonly<Transport>;
}

export interface StdioMcpHandle {
  close(): Promise<void>;
}

/**
 * Serve the game MCP tools over stdin/stdout.
 *
 * The tool handlers read the same in-process `GameStore` as the web app, so a
 * client that launches this process plays against the browser served by the
 * same process rather than against a second copy of the state. stdout is the
 * MCP channel: the caller must send every log line to stderr.
 */
export function serveStdioMcp(options: Readonly<StdioMcpOptions>): StdioMcpHandle {
  return serveStdio(
    () => createMcpServer(options.store, options.review ?? null, options.profiles ?? null),
    {
      ...(options.transport ? { transport: options.transport } : {}),
      onerror: (error) => {
        options.onError?.(error);
      }
    }
  );
}
