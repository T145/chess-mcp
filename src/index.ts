#!/usr/bin/env node
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';

import type { ViteDevServer } from 'vite';

import { AnalysisLibrary } from './analysis/library.js';
import { CourseStore } from './courses/store.js';
import { CoachService } from './coach/service.js';
import { ProgressStore } from './courses/progress.js';
import { BotDriver } from './bots/driver.js';
import { installBots, isPresetInstalled } from './bots/cache.js';
import { EngineManager } from './engine/manager.js';
import { ExplorerService } from './explorer/service.js';
import { openInBrowser } from './openBrowser.js';
import { OpeningService } from './openings/service.js';
import { PlatformService } from './profiles/platforms.js';
import { PlayerOverviewService } from './profiles/overview.js';
import { ProfileStore } from './profiles/store.js';
import { PuzzleService } from './puzzles/service.js';
import { WebReader } from './research/reader.js';
import { openMaiaReader } from './review/maiaRead.js';
import { ReviewService } from './review/service.js';
import { createApp } from './server/app.js';
import { serveWebUi } from './server/web.js';
import { attachWebSocket, closeWebSocketServer } from './server/ws.js';
import { findBotPreset } from './shared/bots.js';
import { serveStdioMcp } from './stdio.js';
import { resolveDataDir } from './storage.js';
import { GameStore } from './store.js';
import { TablebaseService } from './tablebase/service.js';
import { TrainingPlanService } from './training/service.js';
import { BoardAssetService } from './boards/service.js';
import { PieceThemeAssetService } from './pieceThemes/service.js';
import { runStartupTasks, type StartupTask } from './startup.js';

interface CliOptions {
  dev: boolean;
  port: number;
  dataDir: string;
  /** Explicit Stockfish path; null means auto-detect then download. */
  enginePath: string | null;
  engineDepth: number;
  /** Allow automatic Stockfish and runtime theme downloads when possible. */
  engineDownload: boolean;
  /** Download missing bot engines and networks automatically on startup. */
  botDownload: boolean;
  /** Seat bots in games and let them answer moves. */
  bots: boolean;
  /** Also serve the game MCP tools over stdin/stdout, for npx-style clients. */
  stdio: boolean;
  /** Open the lobby in the default browser; null means "on in stdio mode". */
  open: boolean | null;
  help: boolean;
}

function usage(): string {
  return [
    'Usage: chess-mcp [options]',
    '',
    'Options:',
    '  --port <number>  Port to listen on (default: 6464, env: PORT)',
    '  --data-dir <dir> Directory for saved games, courses, and assets (env: CHESS_MCP_DATA_DIR)',
    '  --engine <path>  Use a local Stockfish binary (env: CHESS_MCP_ENGINE)',
    '  --engine-depth <n>  Analysis depth per position (default: 14)',
    '  --no-engine-download  Never download Stockfish, bots, piece/board themes, opening data, or puzzles automatically',
    '  --no-bot-download    Never download bot engines or networks automatically',
    '  --no-bots        Do not seat bots or answer their moves',
    '  --stdio          Also serve the game MCP tools on stdin/stdout (logs move to stderr)',
    '  --open           Open the Games page in your browser on start (default with --stdio)',
    '  --no-open        Never open a browser',
    '  --dev            Serve the React app with Vite middleware (no build needed)',
    '  -h, --help       Show this help',
    '',
    'By default games and courses are saved to "Saved Games/chess-mcp" on Windows,',
    '"~/Library/Application Support/chess-mcp" on macOS, and',
    '"$XDG_DATA_HOME/chess-mcp" (or "~/.local/share/chess-mcp") on Linux.',
    '',
    'The server always binds to 127.0.0.1. Open the printed URL in a browser.',
    'MCP clients connect to http://127.0.0.1:<port>/mcp (games) and',
    'http://127.0.0.1:<port>/mcp/courses (course authoring).',
    'With --stdio the same process also speaks MCP on stdin/stdout, so a client',
    'can launch the app and its MCP server with one command.',
    '',
    'When downloads are enabled, Stockfish, the local-only piece themes and board',
    'art, the Lichess opening names, and the Lichess puzzle export are fetched into',
    'the data directory. Use --no-engine-download to disable all of them.'
  ].join('\n');
}

function parseArgs(argv: readonly string[]): CliOptions {
  const envDepth = Number(process.env.CHESS_MCP_ENGINE_DEPTH ?? 14);
  const envOpen = process.env.CHESS_MCP_OPEN;
  const options: CliOptions = {
    dev: false,
    port: Number(process.env.PORT ?? 6464),
    dataDir: resolveDataDir(),
    enginePath: process.env.CHESS_MCP_ENGINE?.trim() ?? null,
    engineDepth: Number.isInteger(envDepth) ? envDepth : 14,
    engineDownload: process.env.CHESS_MCP_NO_ENGINE_DOWNLOAD !== '1',
    botDownload: process.env.CHESS_MCP_NO_BOT_DOWNLOAD !== '1',
    bots: process.env.CHESS_MCP_NO_BOTS !== '1',
    stdio: process.env.CHESS_MCP_STDIO === '1',
    open: envOpen === '1' ? true : envOpen === '0' ? false : null,
    help: false
  };

  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg) continue;
    if (arg === '--dev') {
      options.dev = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--port') {
      const value = argv[index + 1];
      if (!value) throw new Error('--port needs a number');
      options.port = Number(value);
      index += 1;
    } else if (arg.startsWith('--port=')) {
      options.port = Number(arg.slice('--port='.length));
    } else if (arg === '--data-dir') {
      const value = argv[index + 1];
      if (!value) throw new Error('--data-dir needs a path');
      options.dataDir = path.resolve(value);
      index += 1;
    } else if (arg.startsWith('--data-dir=')) {
      const value = arg.slice('--data-dir='.length);
      if (!value) throw new Error('--data-dir needs a path');
      options.dataDir = path.resolve(value);
    } else if (arg === '--engine') {
      const value = argv[index + 1];
      if (!value) throw new Error('--engine needs a path');
      options.enginePath = path.resolve(value);
      index += 1;
    } else if (arg.startsWith('--engine=')) {
      const value = arg.slice('--engine='.length);
      if (!value) throw new Error('--engine needs a path');
      options.enginePath = path.resolve(value);
    } else if (arg === '--engine-depth') {
      const value = argv[index + 1];
      if (!value) throw new Error('--engine-depth needs a number');
      options.engineDepth = Number(value);
      index += 1;
    } else if (arg.startsWith('--engine-depth=')) {
      options.engineDepth = Number(arg.slice('--engine-depth='.length));
    } else if (arg === '--no-engine-download') {
      options.engineDownload = false;
    } else if (arg === '--no-bot-download') {
      options.botDownload = false;
    } else if (arg === '--no-bots') {
      options.bots = false;
    } else if (arg === '--stdio') {
      options.stdio = true;
    } else if (arg === '--stdio=true') {
      options.stdio = true;
    } else if (arg === '--stdio=false') {
      options.stdio = false;
    } else if (arg === '--open' || arg === '--open=true') {
      options.open = true;
    } else if (arg === '--no-open' || arg === '--open=false') {
      options.open = false;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65_535) {
    throw new Error(`Invalid port: ${options.port}`);
  }
  if (
    !Number.isInteger(options.engineDepth) ||
    options.engineDepth < 4 ||
    options.engineDepth > 30
  ) {
    throw new Error(`Invalid engine depth: ${options.engineDepth}. Use 4-30.`);
  }

  return options;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv);
  if (options.help) {
    console.log(usage());
    return;
  }

  const profiles = new ProfileStore({ dataDir: options.dataDir });
  const store = new GameStore({ dataDir: options.dataDir, profiles });
  const platforms = new PlatformService({ profiles, store });
  const overview = new PlayerOverviewService({ profiles, platforms });

  // stdout is the MCP channel in stdio mode, so every log line goes to stderr.
  const log: (message: string) => void = options.stdio
    ? (message) => {
        console.error(message);
      }
    : (message) => {
        console.log(message);
      };

  const courses = new CourseStore({ dataDir: options.dataDir });
  const courseProgress = new ProgressStore({ dataDir: options.dataDir });
  const pieceThemes = new PieceThemeAssetService({
    dataDir: options.dataDir,
    enabled: options.engineDownload,
    log
  });
  const boards = new BoardAssetService({
    dataDir: options.dataDir,
    enabled: options.engineDownload,
    log
  });
  const openings = new OpeningService({
    dataDir: options.dataDir,
    enabled: options.engineDownload,
    log
  });
  const puzzles = new PuzzleService({
    dataDir: options.dataDir,
    enabled: options.engineDownload,
    log
  });

  // Each asset task joins its service's own in-flight run, so the engine hook
  // can ask for the theme and board caches again while Stockfish downloads.
  const assetTasks: readonly StartupTask[] = [
    { name: 'piece themes', run: () => pieceThemes.ensureAll() },
    { name: 'board assets', run: () => boards.ensureAll() }
  ];
  // A disabled service resolves without touching the network, so every task
  // registers and the command line decides which of them do any work.
  const startupTasks: StartupTask[] = [
    ...assetTasks,
    { name: 'openings', run: () => openings.ensure() },
    { name: 'puzzles', run: () => puzzles.ensure() }
  ];
  const engine = new EngineManager({
    dataDir: options.dataDir,
    explicitPath: options.enginePath,
    autoInstall: options.engineDownload,
    depth: options.engineDepth,
    onInstallStart: () => runStartupTasks(assetTasks, log),
    log
  });
  // Reviews use Maia for the rating-conditioned labels when its model is on
  // disk. It is optional: without it the labels fall back to the engine, and
  // `--no-engine-download` keeps the network out of the picture either way.
  const maia = options.engineDownload
    ? await openMaiaReader({ dataDir: options.dataDir, log })
    : null;
  const review = new ReviewService({
    store,
    engine,
    storage: store.storage,
    depth: options.engineDepth,
    openings,
    maia,
    log
  });
  const training = new TrainingPlanService({
    overview,
    profiles,
    review,
    puzzles,
    store
  });
  const bots = options.bots
    ? new BotDriver({
        store,
        dataDir: options.dataDir,
        log
      })
    : null;
  bots?.start();
  const research = new WebReader({ dataDir: options.dataDir });
  const coach = new CoachService({ store, dataDir: options.dataDir });

  // Fetch missing bot engines and networks in the background, the same way the
  // managed Stockfish build and opening book are fetched. Requests are already
  // being served while this runs, and /api/bots reports a preset as installed
  // as soon as its files land.
  if (bots && options.engineDownload && options.botDownload) {
    startupTasks.push({
      name: 'bot engines',
      run: () =>
        installBots({
          dataDir: options.dataDir,
          log: (message) => {
            log(`Bots: ${message}`);
          }
        })
    });
  }

  // Every task fills a cache of its own, so they run side by side while the
  // server binds and serves; a failure is logged by name and the rest carry on.
  void runStartupTasks(startupTasks, log);

  // One installer probe shared by the HTTP API and the MCP tools, so both seat
  // bots under the same rules; null keeps bots off every surface with --no-bots.
  const botStatus = bots
    ? {
        installed: (presetId: string) => {
          const preset = findBotPreset(presetId);
          return preset ? isPresetInstalled(preset, options.dataDir) : false;
        }
      }
    : null;
  const explorer = new ExplorerService();
  const tablebase = new TablebaseService();
  const analyses = new AnalysisLibrary({ dataDir: options.dataDir });
  const { app, mcpHandler, courseMcpHandler } = createApp(store, {
    explorer,
    tablebase,
    analyses,
    review,
    pieceThemes,
    boards,
    openings,
    puzzles,
    courses,
    courseProgress,
    profiles,
    platforms,
    overview,
    training,
    engine,
    bots: botStatus,
    research,
    coach
  });
  const server = createHttpServer((req, res) => {
    app(req, res);
  });
  const wss = attachWebSocket(server, store, {
    allowViteHmr: options.dev,
    review,
    courses,
    courseProgress,
    coach
  });

  // A client that launches the package can speak MCP on stdin/stdout while the
  // very same process serves the web app, so both share one GameStore.
  const stdio = options.stdio
    ? serveStdioMcp({
        store,
        review,
        profiles,
        overview,
        training,
        bots: botStatus,
        research,
        coach,
        tablebase,
        onError: (error) => {
          console.error('MCP stdio error:', error);
        }
      })
    : null;

  let vite: ViteDevServer | null = null;

  if (options.dev) {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      configFile: path.resolve(process.cwd(), 'vite.config.ts'),
      server: {
        middlewareMode: true,
        ws: { server }
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    // Resolve the SPA next to this module so the npm package works from any cwd.
    const webDist = path.join(import.meta.dirname, 'web');
    if (!serveWebUi(app, webDist)) {
      console.warn('Web UI is not built. Run "npm run build" or start with "npm run dev".');
      app.use((_req, res) => {
        res
          .status(503)
          .type('text/plain')
          .send('Web UI not built. Run "npm run build" or start with "npm run dev".\n');
      });
    }
  }

  server.on('error', (error) => {
    if ('code' in error && error.code === 'EADDRINUSE') {
      // Failing fast matters under `tsx watch`: a process that cannot bind would
      // otherwise stay alive, respawn on every edit, and bury the cause under a
      // repeated boot banner plus the same stack trace each time.
      console.error(
        options.stdio
          ? `Port ${options.port} is already in use. Stdio mode shares its state with this ` +
              "process's web app, so stop the other chess-mcp instance or pass --port <number>."
          : `Port ${options.port} is already in use: another chess-mcp instance still owns it. ` +
              'Stop that process or pass --port <number>, then start again.'
      );
      process.exit(1);
    }
    console.error('Server error:', error);
    process.exitCode = 1;
  });

  server.listen(options.port, '127.0.0.1', () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : options.port;
    log(`Chess MCP is running at http://127.0.0.1:${port}`);
    log(`MCP endpoint: http://127.0.0.1:${port}/mcp (Streamable HTTP)`);
    log(`Course authoring MCP: http://127.0.0.1:${port}/mcp/courses (separate tool list)`);
    log(`Saved games, accounts, and courses: ${options.dataDir}`);
    if (stdio) log('MCP over stdio: ready (logs are written to stderr).');
    if (options.dev) log('Vite dev middleware is active (HMR enabled).');
    if (options.open ?? options.stdio) {
      const url = `http://127.0.0.1:${port}/`;
      log(`Opening the lobby: ${url}`);
      openInBrowser(url, log);
    }
  });

  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    log(`\n${signal} received; shutting down...`);

    try {
      if (vite) await vite.close();
      if (stdio) await stdio.close();
      await closeWebSocketServer(wss);
      await mcpHandler.close();
      await courseMcpHandler.close();
      await bots?.dispose();
      review.dispose();
      await maia?.dispose();
      await engine.dispose();
      puzzles.dispose();
      analyses.close();
      courseProgress.dispose();
      courses.dispose();
      coach.dispose();
      profiles.dispose();
      store.dispose();
    } catch (error) {
      console.error('Shutdown error:', error);
    }

    server.closeAllConnections();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

try {
  await main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
