import { serveStdio } from '@modelcontextprotocol/server/stdio';
import type { Transport } from '@modelcontextprotocol/server';

import type { BotInstallStatus } from './bots/seat.js';
import type { CoachRoutes } from './coach/service.js';
import { createMcpServer } from './mcp.js';
import type { PlayerOverviewRoutes } from './profiles/overview.js';
import type { ProfileRoutes } from './profiles/store.js';
import type { WebReaderRoutes } from './research/reader.js';
import type { ReviewRoutes } from './review/service.js';
import type { GameStore } from './store.js';
import type { TablebaseRoutes } from './tablebase/service.js';
import type { TrainingPlanRoutes } from './training/service.js';

interface StdioMcpOptions {
  readonly store: Readonly<GameStore>;
  readonly review?: ReviewRoutes | null;
  readonly profiles?: Readonly<ProfileRoutes> | null;
  /** Player overview for linked platform accounts; null when disabled. */
  readonly overview?: Readonly<PlayerOverviewRoutes> | null;
  /** Personalized training plan; null when disabled. */
  readonly training?: Readonly<TrainingPlanRoutes> | null;
  /** Bot installer probe for create_game's bot option; null with --no-bots. */
  readonly bots?: Readonly<BotInstallStatus> | null;
  /** Web research behind read_url; omitted in tests that have no reader. */
  readonly research?: Readonly<WebReaderRoutes> | null;
  /** Live-game coaching behind the coach tools; omitted when unavailable. */
  readonly coach?: Readonly<CoachRoutes> | null;
  /** Endgame tablebase behind probe_tablebase; omitted when unavailable. */
  readonly tablebase?: Readonly<TablebaseRoutes> | null;
  /** Out-of-band transport errors (reporting only; never written to the stream). */
  readonly onError?: (error: Readonly<Error>) => void;
  /** Override the transport; defaults to the process's stdin/stdout. Used by tests. */
  readonly transport?: Readonly<Transport>;
}

interface StdioMcpHandle {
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
    () =>
      createMcpServer(
        options.store,
        options.review ?? null,
        options.profiles ?? null,
        null,
        options.bots ?? null,
        options.research ?? null,
        options.coach ?? null,
        options.tablebase ?? null,
        options.overview ?? null,
        options.training ?? null
      ),
    {
      ...(options.transport ? { transport: options.transport } : {}),
      onerror: (error) => {
        options.onError?.(error);
      }
    }
  );
}
