import { McpServer } from '@modelcontextprotocol/server';

import type { PositionEngine } from './courses/analysis.js';
import type { CourseMcpContext, OpeningCatalogSource } from './courses/mcp/context.js';
import { COURSE_INSTRUCTIONS } from './courses/mcp/instructions.js';
import { registerCourseTools } from './courses/mcp/tools/courseTools.js';
import { registerOpeningTools } from './courses/mcp/tools/openingTools.js';
import type { CourseRoutes } from './courses/store.js';
import type { WebReaderRoutes } from './research/reader.js';
import { registerResearchTools } from './research/mcp/tools/researchTools.js';
import { VERSION } from './version.js';

// Preserved for callers that imported these from the course MCP entry point.
export type { OpeningCatalogSource } from './courses/mcp/context.js';
export { formatCourseSummary } from './courses/mcp/format.js';

/**
 * The course-authoring MCP server. It is mounted on its own path (`/mcp/courses`)
 * so a client configured for playing (`/mcp`) never discovers course tools and
 * cannot consult local lesson material mid-game.
 */
export function createCourseMcpServer(
  courses: CourseRoutes,
  openings: OpeningCatalogSource | null = null,
  engine: PositionEngine | null = null,
  research: Readonly<WebReaderRoutes> | null = null
): McpServer {
  const server = new McpServer(
    {
      name: 'chess-mcp-courses',
      version: VERSION
    },
    { instructions: COURSE_INSTRUCTIONS }
  );

  const ctx: CourseMcpContext = { courses, openings, engine };
  registerOpeningTools(server, ctx);
  registerResearchTools(server, research);
  registerCourseTools(server, ctx);

  return server;
}
