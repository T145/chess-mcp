#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';

import express from 'express';
import type { ViteDevServer } from 'vite';

import { CourseStore } from './courses/store.js';
import { ProgressStore } from './courses/progress.js';
import { EngineManager } from './engine/manager.js';
import { OpeningService } from './openings/service.js';
import { ProfileStore } from './profiles/store.js';
import { ReviewService } from './review/service.js';
import { createApp } from './server/app.js';
import { attachWebSocket, closeWebSocketServer } from './server/ws.js';
import { resolveDataDir } from './storage.js';
import { GameStore } from './store.js';
import { ThemeAssetService } from './themes/service.js';

interface CliOptions {
  dev: boolean;
  port: number;
  dataDir: string;
  /** Explicit Stockfish path; null means auto-detect then download. */
  enginePath: string | null;
  engineDepth: number;
  /** Allow automatic Stockfish and runtime theme downloads when possible. */
  engineDownload: boolean;
  /** Serve the separate course-authoring MCP endpoint and course storage. */
  courses: boolean;
  help: boolean;
}

function usage(): string {
  return [
    'Usage: chess-mcp [options]',
    '',
    'Options:',
    '  --port <number>  Port to listen on (default: 3000, env: PORT)',
    '  --data-dir <dir> Directory for saved games, courses, and assets (env: CHESS_MCP_DATA_DIR)',
    '  --engine <path>  Use a local Stockfish binary (env: CHESS_MCP_ENGINE)',
    '  --engine-depth <n>  Analysis depth per position (default: 14)',
    '  --no-engine-download  Never download Stockfish, piece themes, or opening data automatically',
    '  --no-courses     Disable the course-authoring endpoint and course storage',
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
    '',
    'When downloads are enabled, Stockfish, the local-only piece themes, and the',
    'Lichess opening names are fetched into the data directory. Use',
    '--no-engine-download to disable all three.'
  ].join('\n');
}

function parseArgs(argv: readonly string[]): CliOptions {
  const envDepth = Number(process.env.CHESS_MCP_ENGINE_DEPTH ?? 14);
  const options: CliOptions = {
    dev: false,
    port: Number(process.env.PORT ?? 3000),
    dataDir: resolveDataDir(),
    enginePath: process.env.CHESS_MCP_ENGINE?.trim() ?? null,
    engineDepth: Number.isInteger(envDepth) ? envDepth : 14,
    engineDownload: process.env.CHESS_MCP_NO_ENGINE_DOWNLOAD !== '1',
    courses: process.env.CHESS_MCP_NO_COURSES !== '1',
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
    } else if (arg === '--no-courses') {
      options.courses = false;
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
  const courses = options.courses ? new CourseStore({ dataDir: options.dataDir }) : null;
  const courseProgress = courses ? new ProgressStore({ dataDir: options.dataDir }) : null;
  const themes = new ThemeAssetService({
    dataDir: options.dataDir,
    enabled: options.engineDownload,
    log: (message) =>{  console.log(message); }
  });
  if (options.engineDownload) void themes.ensureAll();
  const openings = new OpeningService({
    dataDir: options.dataDir,
    enabled: options.engineDownload,
    log: (message) =>{  console.log(message); }
  });
  if (options.engineDownload) void openings.ensure();
  const engine = new EngineManager({
    dataDir: options.dataDir,
    explicitPath: options.enginePath,
    autoInstall: options.engineDownload,
    depth: options.engineDepth,
    onInstallStart: () => themes.ensureAll(),
    log: (message) =>{  console.log(message); }
  });
  const review = new ReviewService({
    store,
    engine,
    storage: store.storage,
    depth: options.engineDepth,
    openings,
    log: (message) =>{  console.log(message); }
  });
  const { app, mcpHandler, courseMcpHandler } = createApp(store, {
    review,
    themes,
    openings,
    courses,
    courseProgress,
    profiles
  });
  const server = createHttpServer((req, res) => { app(req, res); });
  const wss = attachWebSocket(server, store, {
    allowViteHmr: options.dev,
    review,
    courses,
    courseProgress
  });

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
    const webDist = path.resolve(process.cwd(), 'dist', 'web');
    const indexHtml = path.join(webDist, 'index.html');
    if (existsSync(indexHtml)) {
      app.use(express.static(webDist));
      app.use((req, res, next) => {
        if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/mcp')) {
          next();
          return;
        }
        res.sendFile(indexHtml);
      });
    } else {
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
    console.error('Server error:', error);
    process.exitCode = 1;
  });

  server.listen(options.port, '127.0.0.1', () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : options.port;
    console.log(`Chess MCP is running at http://127.0.0.1:${port}`);
    console.log(`MCP endpoint: http://127.0.0.1:${port}/mcp (Streamable HTTP)`);
    if (courseMcpHandler) {
      console.log(
        `Course authoring MCP: http://127.0.0.1:${port}/mcp/courses (separate tool list)`
      );
    } else {
      console.log('Course authoring is disabled (--no-courses).');
    }
    console.log(`Saved games, accounts, and courses: ${options.dataDir}`);
    if (options.dev) console.log('Vite dev middleware is active (HMR enabled).');
  });

  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    console.log(`\n${signal} received; shutting down...`);

    try {
      if (vite) await vite.close();
      await closeWebSocketServer(wss);
      await mcpHandler.close();
      if (courseMcpHandler) await courseMcpHandler.close();
      review.dispose();
      await engine.dispose();
      courseProgress?.dispose();
      courses?.dispose();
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
