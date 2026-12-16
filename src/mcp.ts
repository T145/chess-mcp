import { McpServer } from '@modelcontextprotocol/server';

import type { McpContext } from './mcp/context.js';
import { registerGameTools } from './mcp/tools/gameTools.js';
import { registerProfileTools } from './mcp/tools/profileTools.js';
import { registerReviewTools } from './mcp/tools/reviewTools.js';
import type { PlatformRoutes } from './profiles/platforms.js';
import type { ProfileRoutes } from './profiles/store.js';
import type { ReviewRoutes } from './review/service.js';
import type { GameStore } from './store.js';
import { VERSION } from './version.js';

/**
 * Build the game-playing MCP server. Tools are grouped by domain; the account
 * tools register first so they appear ahead of the game tools in the list.
 */
export function createMcpServer(
  store: Readonly<GameStore>,
  review: ReviewRoutes | null = null,
  profiles: Readonly<ProfileRoutes> | null = null,
  platforms: Readonly<PlatformRoutes> | null = null
): McpServer {
  const server = new McpServer({
    name: 'chess-mcp',
    version: VERSION
  });

  const ctx: McpContext = { store, review, profiles, platforms };
  registerProfileTools(server, ctx);
  registerGameTools(server, ctx);
  registerReviewTools(server, ctx);

  return server;
}
