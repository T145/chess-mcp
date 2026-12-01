/**
 * How a bot preset becomes a running engine: its command, argv, and UCI options.
 *
 * Binary engines run from the shared engine cache, Stockfish from the app's
 * managed copy, and Maia from its pinned ONNX model. Sessions are per seat: a
 * UCI engine needs its own process, while ONNX sessions share the loaded model
 * and keep only the seat's rating and seed.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { engineCandidates, managedEnginePath } from '../engine/locate.js';
import { ENGINE_RELEASE } from '../engine/releases.js';
import {
  searchFor,
  selectBotVariant,
  type BotCapabilities,
  type BotPlatform,
  type BotPreset,
  type BotSearchBudget
} from '../shared/bots.js';
import { botCacheDir, botCapabilities, findOnPath, hostBotPlatform } from './cache.js';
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

/** Backends reported by `lc0 --help`, used to pick the best available one. */
export function parseBackendChoices(helpText: string): string[] {
  const match = /--backend=CHOICE[\s\S]{0,600}?VALUES:\s*([a-z0-9_,-]+)/iu.exec(helpText);
  return (
    match?.[1]
      ?.split(',')
      .map((value) => value.trim())
      .filter(Boolean) ?? []
  );
}

/** First preferred backend the binary actually reports, or null. */
export function pickBackend(helpText: string, preferred: readonly string[]): string | null {
  const choices = parseBackendChoices(helpText);
  return preferred.find((candidate) => choices.includes(candidate)) ?? null;
}

const backendCache = new Map<string, string | null>();

function detectBackend(command: string, preferred: readonly string[]): string | null {
  const cached = backendCache.get(command);
  if (cached !== undefined) return cached;

  let picked: string | null = null;
  try {
    const result = spawnSync(command, ['--help'], {
      encoding: 'utf8',
      timeout: 5_000,
      windowsHide: true
    });
    picked = pickBackend(`${result.stdout ?? ''}\n${result.stderr ?? ''}`, preferred);
  } catch {
    picked = null;
  }
  backendCache.set(command, picked);
  return picked;
}

/** Build the launch description for a binary or Stockfish bot seat. */
export function resolveBotLaunch(
  preset: Readonly<BotPreset>,
  dataDir: string,
  override?: string | null,
  platform: BotPlatform = hostBotPlatform(),
  capabilities: Readonly<BotCapabilities> = botCapabilities()
): BotLaunch {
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

  const variant = selectBotVariant(preset, platform, capabilities);
  if (!variant) {
    throw new Error(`${preset.name} is not available on ${platform}.`);
  }

  let command: string;
  if (override) {
    command = path.resolve(override);
    if (!existsSync(command)) throw new Error(`Engine not found at ${command}.`);
  } else if (variant.external) {
    const located = findOnPath(variant.executable);
    if (!located) {
      throw new Error(
        `${preset.name} needs "${variant.executable}" on PATH. Install it with your package ` +
          'manager or build it from source, then run: pnpm bots install ' +
          preset.id
      );
    }
    command = located;
  } else {
    if (!variant.executable) throw new Error(`${preset.id} has no executable.`);
    command = path.join(botCacheDir(dataDir), variant.executable);
    if (!existsSync(command)) {
      throw new Error(`${preset.id} is not installed. Run: pnpm bots install ${preset.id}`);
    }
  }

  const root = botCacheDir(dataDir);
  const args = (variant.args ?? []).map((arg) => arg.replaceAll('{cache}', root));
  if (variant.backends && variant.backends.length > 0) {
    const backend = detectBackend(command, variant.backends);
    if (backend) args.push(`--backend=${backend}`);
  }

  return { command, args, uciOptions: variant.uciOptions ?? {} };
}

/** How long one engine call may take before the driver gives up on the move. */
export function botMoveTimeoutMs(
  preset: Readonly<BotPreset>,
  platform: BotPlatform = hostBotPlatform(),
  capabilities: Readonly<BotCapabilities> = botCapabilities()
): number {
  // The ONNX graph is already loaded when a session exists; one forward pass.
  if (preset.kind === 'onnx') return 60_000;
  const search = selectBotVariant(preset, platform, capabilities)?.search ?? preset.search;
  if (search.kind === 'depth' || search.kind === 'movetime') {
    return search.movetimeMs + 15_000;
  }
  return 20_000;
}

/** The search budget this host's selected variant uses. */
export function hostBotSearch(preset: Readonly<BotPreset>): BotSearchBudget {
  return searchFor(preset, hostBotPlatform(), botCapabilities());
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
