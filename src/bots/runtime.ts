/**
 * How a bot preset becomes a running engine: its command, argv, and UCI options.
 *
 * Binary engines run from the shared engine cache, Stockfish from the app's
 * managed copy, and Maia from its pinned ONNX model. Sessions are per seat: a
 * UCI engine needs its own process, while ONNX sessions share the loaded model
 * and keep only the seat's rating and seed.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { engineCandidates, managedEnginePath } from '../engine/locate.js';
import { ENGINE_RELEASE } from '../engine/releases.js';
import { type BotPreset } from '../shared/bots.js';
import { botCacheDir } from './cache.js';
import { BotEngine } from './uci.js';

export interface BotLaunch {
  readonly command: string;
  readonly args: readonly string[];
  readonly uciOptions: Readonly<Record<string, string>>;
}

/** Optional per-move context. UCI engines ignore it; ONNX Maia uses it. */
export interface BotMoveContext {
  /** FENs before the current position, oldest first (at most 8 are used). */
  readonly history?: readonly string[];
  /** Ply of the position being played, for deterministic per-move sampling. */
  readonly ply?: number;
}

/** What the driver needs from an engine (and what tests fake). */
export interface BotSession {
  readonly engineName: string;
  move(
    fen: string,
    go: readonly string[],
    timeoutMs: number,
    context?: Readonly<BotMoveContext>
  ): Promise<string>;
  newGame(): Promise<void>;
  dispose(): Promise<void>;
}

/**
 * Find the Stockfish binary the server would use: an explicit path, PATH, a
 * common install folder, then the app's managed download.
 */
export function resolveStockfishPath(dataDir: string, explicit?: string | null): string {
  const requested = explicit ?? process.env.CHESS_MCP_ENGINE?.trim() ?? null;
  if (requested) {
    const resolved = path.resolve(requested);
    if (!existsSync(resolved)) throw new Error(`Engine not found at ${resolved}.`);
    return resolved;
  }

  for (const candidate of engineCandidates({})) {
    if (existsSync(candidate)) return candidate;
  }

  const managed = managedEnginePath(dataDir, ENGINE_RELEASE.tag, process.platform);
  if (existsSync(managed)) return managed;

  throw new Error(
    'Stockfish was not found. Start the app once so it downloads the managed build, or pass --engine <path>.'
  );
}

/** Build the launch description for a binary or Stockfish bot seat. */
export function resolveBotLaunch(preset: Readonly<BotPreset>, dataDir: string): BotLaunch {
  if (preset.kind === 'stockfish') {
    return {
      command: resolveStockfishPath(dataDir),
      args: [],
      uciOptions: preset.uciOptions ?? {}
    };
  }

  if (preset.kind === 'onnx') {
    throw new Error(`${preset.id} is an ONNX model, not a UCI engine.`);
  }

  if (!preset.executable) throw new Error(`${preset.id} has no executable.`);
  const root = botCacheDir(dataDir);
  const command = path.join(root, preset.executable);
  if (!existsSync(command)) {
    throw new Error(`${preset.id} is not installed. Run: pnpm bots install ${preset.id}`);
  }
  return {
    command,
    args: (preset.args ?? []).map((arg) => arg.replaceAll('{cache}', root)),
    uciOptions: preset.uciOptions ?? {}
  };
}

/** How long one engine call may take before the driver gives up on the move. */
export function botMoveTimeoutMs(preset: Readonly<BotPreset>): number {
  // The ONNX graph is already loaded when a session exists; one forward pass.
  if (preset.kind === 'onnx') return 60_000;
  if (preset.search.kind === 'depth' || preset.search.kind === 'movetime') {
    return preset.search.movetimeMs + 15_000;
  }
  return 20_000;
}

export async function openBotSession(
  preset: Readonly<BotPreset>,
  rating: number,
  seed: number,
  dataDir: string,
  override?: string | null
): Promise<BotSession> {
  if (preset.kind === 'onnx') {
    // Loaded on demand so a server without the ONNX runtime never imports it.
    const { openMaiaOnnx } = await import('./maia.js');
    return openMaiaOnnx(preset, rating, seed, dataDir, override ?? null);
  }

  const launch = resolveBotLaunch(preset, dataDir);
  return BotEngine.start({
    command: override ?? launch.command,
    args: launch.args,
    uciOptions: launch.uciOptions
  });
}
