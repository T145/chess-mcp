import { McpServer } from '@modelcontextprotocol/server';

import type { BotInstallStatus } from './bots/seat.js';
import type { CoachRoutes } from './coach/service.js';
import type { McpContext } from './mcp/context.js';
import { GAME_INSTRUCTIONS } from './mcp/instructions.js';
import { registerCoachTools } from './mcp/tools/coachTools.js';
import { registerGameTools } from './mcp/tools/gameTools.js';
import { registerProfileTools } from './mcp/tools/profileTools.js';
import { registerReviewTools } from './mcp/tools/reviewTools.js';
import { registerTablebaseTools } from './mcp/tools/tablebaseTools.js';
import type { PlatformRoutes } from './profiles/platforms.js';
import type { PlayerOverviewRoutes } from './profiles/overview.js';
import type { ProfileRoutes } from './profiles/store.js';
import type { WebReaderRoutes } from './research/reader.js';
import { registerResearchTools } from './research/mcp/tools/researchTools.js';
import type { ReviewRoutes } from './review/service.js';
import type { GameStore } from './store.js';
import type { TablebaseRoutes } from './tablebase/service.js';
import type { TrainingPlanRoutes } from './training/service.js';
import { VERSION } from './version.js';

/**
 * Build the game-playing MCP server. Tools are grouped by domain; the account
 * tools register first so they appear ahead of the game tools in the list.
 * `bots` is the installer probe used by create_game to seat a bot; null when
 * the server runs with --no-bots. `research` adds the read_url tool; null when
 * the server was started without a web reader. `coach` adds the live-coaching
 * tools, `tablebase` adds probe_tablebase, `overview` adds player_overview, and
 * `training` adds training_plan; null disables them.
 */
export function createMcpServer(
  store: Readonly<GameStore>,
  review: ReviewRoutes | null = null,
  profiles: Readonly<ProfileRoutes> | null = null,
  platforms: Readonly<PlatformRoutes> | null = null,
  bots: Readonly<BotInstallStatus> | null = null,
  research: Readonly<WebReaderRoutes> | null = null,
  coach: Readonly<CoachRoutes> | null = null,
  tablebase: Readonly<TablebaseRoutes> | null = null,
  overview: Readonly<PlayerOverviewRoutes> | null = null,
  training: Readonly<TrainingPlanRoutes> | null = null
): McpServer {
  const server = new McpServer(
    {
      name: 'chess-mcp',
      version: VERSION
    },
    { instructions: GAME_INSTRUCTIONS }
  );

  const ctx: McpContext = {
    store,
    review,
    profiles,
    platforms,
    bots,
    research,
    coach,
    tablebase,
    overview,
    training
  };
  registerProfileTools(server, ctx);
  registerGameTools(server, ctx);
  registerReviewTools(server, ctx);
  registerCoachTools(server, ctx);
  registerResearchTools(server, research);
  registerTablebaseTools(server, ctx);

  return server;
}
