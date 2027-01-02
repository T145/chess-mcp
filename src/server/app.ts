import { createMcpExpressApp } from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Express, NextFunction, Request, Response } from 'express';

import { AnalysisLibrary } from '../analysis/library.js';
import { createCourseMcpServer } from '../courseMcp.js';
import { CoachService } from '../coach/service.js';
import { ProgressStore } from '../courses/progress.js';
import { CourseStore } from '../courses/store.js';
import { UserError } from '../errors.js';
import { ExplorerService } from '../explorer/service.js';
import { TablebaseService } from '../tablebase/service.js';
import { createMcpServer } from '../mcp.js';
import { PlatformService } from '../profiles/platforms.js';
import { PlayerOverviewService } from '../profiles/overview.js';
import { ProfileStore } from '../profiles/store.js';
import type { GameStore } from '../store.js';
import { TrainingPlanService } from '../training/service.js';
import { registerAnalysisRoutes } from './routes/analysis.js';
import { registerAnalysisLibraryRoutes } from './routes/analysisLibrary.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerCoachRoutes } from './routes/coach.js';
import { registerCourseRoutes } from './routes/courses.js';
import { registerExplorerRoutes } from './routes/explorer.js';
import { registerGameRoutes } from './routes/games.js';
import { registerOverviewRoutes } from './routes/overview.js';
import { registerPuzzleRoutes } from './routes/puzzles.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerTablebaseRoutes } from './routes/tablebase.js';
import { registerTrainingRoutes } from './routes/training.js';
import type { AppOptions, ServerContext } from './types.js';

// Re-exported so callers keep importing the public types from the app module.
export type {
  AppOptions,
  BotsRoutes,
  CoachRoutes,
  OpeningsRoutes,
  PuzzleRoutes,
  ServerContext
} from './types.js';

export interface AppBundle {
  app: Express;
  /** Game-playing MCP tools only (mounted at /mcp). */
  mcpHandler: ReturnType<typeof createMcpHandler>;
  /**
   * Course-authoring MCP tools only (mounted at /mcp/courses). Kept separate so
   * a playing agent cannot consult local lesson material through its tool list.
   */
  courseMcpHandler: ReturnType<typeof createMcpHandler>;
}

/**
 * Build the Express app plus its two MCP handlers. Every optional collaborator
 * is normalized into a {@link ServerContext} and each route group is registered
 * from its own module.
 */
export function createApp(store: Readonly<GameStore>, options: AppOptions = {}): AppBundle {
  const app = createMcpExpressApp();

  const profiles = options.profiles ?? new ProfileStore();
  const platforms = options.platforms ?? new PlatformService({ profiles, store });
  const coach = options.coach ?? new CoachService({ store });
  const tablebase = options.tablebase ?? new TablebaseService();
  const overview =
    options.overview === undefined
      ? new PlayerOverviewService({ profiles, platforms })
      : options.overview;
  const training =
    options.training === undefined
      ? overview === null
        ? null
        : new TrainingPlanService({
            overview,
            profiles,
            review: options.review ?? null,
            puzzles: options.puzzles ?? null,
            store
          })
      : options.training;
  const mcpHandler = createMcpHandler(() =>
    createMcpServer(
      store,
      options.review ?? null,
      profiles,
      platforms,
      options.bots ?? null,
      options.research ?? null,
      coach,
      tablebase,
      overview,
      training
    )
  );
  const nodeHandler = toNodeHandler(mcpHandler);

  // Courses live on their own MCP endpoint. Keeping the tool lists disjoint is
  // deliberate: a client playing a game at /mcp must not be able to discover
  // local lesson material and consult it mid-game. Both stores default to
  // in-memory instances so course support is always available.
  const courses = options.courses ?? new CourseStore();
  const courseProgress = options.courseProgress ?? new ProgressStore();
  const catalogSource = options.openings?.catalog
    ? { catalog: () => options.openings?.catalog?.() ?? null }
    : null;
  const courseMcpHandler = createMcpHandler(() =>
    createCourseMcpServer(courses, catalogSource, options.engine ?? null, options.research ?? null)
  );
  const courseNodeHandler = toNodeHandler(courseMcpHandler);

  app.all('/mcp/courses', (req, res) => {
    void courseNodeHandler(req, res, req.body);
  });

  app.all('/mcp', (req, res) => {
    void nodeHandler(req, res, req.body);
  });

  const ctx: ServerContext = {
    store,
    profiles,
    platforms,
    overview,
    training,
    review: options.review ?? null,
    pieceThemes: options.pieceThemes ?? null,
    boards: options.boards ?? null,
    openings: options.openings ?? null,
    puzzles: options.puzzles ?? null,
    courses,
    courseProgress,
    engine: options.engine ?? null,
    bots: options.bots ?? null,
    coach,
    explorer: options.explorer ?? new ExplorerService(),
    tablebase,
    analyses: options.analyses ?? new AnalysisLibrary()
  };

  registerSystemRoutes(app, ctx);
  registerAnalysisRoutes(app, ctx);
  registerAnalysisLibraryRoutes(app, ctx);
  registerExplorerRoutes(app, ctx);
  registerTablebaseRoutes(app, ctx);
  registerAuthRoutes(app, ctx);
  registerGameRoutes(app, ctx);
  registerCoachRoutes(app, ctx);
  registerCourseRoutes(app, ctx);
  registerOverviewRoutes(app, ctx);
  registerPuzzleRoutes(app, ctx);
  registerTrainingRoutes(app, ctx);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof UserError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  });

  return { app, mcpHandler, courseMcpHandler };
}
