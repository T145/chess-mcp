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
import { availableParallelism } from 'node:os';
import path from 'node:path';

import { engineCandidates, managedEnginePath } from '../engine/locate.js';
import { ENGINE_RELEASE } from '../engine/releases.js';
import {
  searchFor,
  selectBotVariant,
  usableVariantsFor,
  type BotCapabilities,
  type BotPlatform,
  type BotPreset,
  type BotSearchBudget,
  type BotVariant
} from '../shared/bots.js';
import type { ClockConfig, TimeControlCategory } from '../shared/protocol.js';
import {
  botCacheDir,
  botCapabilities,
  findOnPath,
  hostBotPlatform,
  variantInstalled
} from './cache.js';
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

const backendCache = new Map<string, string[]>();

/** Backends the binary reports, cached per executable. */
function reportedBackends(command: string): string[] {
  const cached = backendCache.get(command);
  if (cached) return cached;

  let choices: string[] = [];
  try {
    const result = spawnSync(command, ['--help'], {
      encoding: 'utf8',
      timeout: 5_000,
      windowsHide: true
    });
    choices = parseBackendChoices(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
  } catch {
    choices = [];
  }
  backendCache.set(command, choices);
  return choices;
}

/** Actual backends, in the variant's preference order. */
function orderedBackends(command: string, preferred: readonly string[]): string[] {
  const reported = reportedBackends(command);
  return preferred.filter((candidate) => reported.includes(candidate));
}

/**
 * Launch candidates for a variant: one per backend it can use, or a single
 * default launch when the engine has no backend switch.
 */
function backendCandidates(
  command: string,
  variant: Readonly<BotVariant>
): Array<string | undefined> {
  if (!variant.backends || variant.backends.length === 0) return [undefined];
  const ordered = orderedBackends(command, variant.backends);
  return ordered.length > 0 ? ordered : [undefined];
}

/** Resolve a variant's executable, whether cached or on PATH. */
function variantCommand(
  preset: Readonly<BotPreset>,
  variant: Readonly<BotVariant>,
  dataDir: string,
  override?: string | null
): string {
  if (override) {
    const command = path.resolve(override);
    if (!existsSync(command)) throw new Error(`Engine not found at ${command}.`);
    return command;
  }

  if (variant.external) {
    const located = findOnPath(variant.executable);
    if (!located) {
      throw new Error(
        `${preset.name} needs "${variant.executable}" on PATH. Install it with your package ` +
          `manager or build it from source, then run: pnpm bots install ${preset.id}`
      );
    }
    return located;
  }

  if (!variant.executable) throw new Error(`${preset.id} has no executable.`);
  const command = path.join(botCacheDir(dataDir), variant.executable);
  if (!existsSync(command)) {
    throw new Error(`${preset.id} is not installed. Run: pnpm bots install ${preset.id}`);
  }
  return command;
}

/** Build a variant's argv, substituting the cache path and backend switch. */
function variantArgs(variant: Readonly<BotVariant>, dataDir: string, backend?: string): string[] {
  const root = botCacheDir(dataDir);
  const args = (variant.args ?? []).map((arg) => arg.replaceAll('{cache}', root));
  if (backend) args.push(`--backend=${backend}`);
  return args;
}

/**
 * Threads per engine. Stockfish's FAQ says to leave one or two processors free;
 * here two bot seats and the review engine can run at the same time, so each
 * engine gets half of what remains, capped at 8.
 */
function botThreads(): number {
  let available = 4;
  try {
    available = availableParallelism();
  } catch {
    // Fall back to a conservative value on platforms without the API.
  }
  return Math.max(1, Math.min(8, Math.floor((available - 2) / 2)));
}

/**
 * Hash size by time control, following Stockfish's published gameplay guidance
 * (16 MB for ultra-bullet, 64 for bullet, 192 for blitz) and growing it for
 * rapid and daily games. Untimed games sit between blitz and rapid.
 */
const BOT_HASH_MB: Readonly<Record<TimeControlCategory, number>> = {
  bullet: 64,
  blitz: 192,
  rapid: 256,
  daily: 256
};

export function botHashMb(category: TimeControlCategory | null): number {
  return category ? BOT_HASH_MB[category] : 128;
}

/**
 * The UCI options a preset asks the host to derive. Empty for engines whose
 * settings are fixed (4ku), model-driven (Maia), or already supplied per variant
 * (lc0's backend threads and network cache).
 */
export function botTuningOptions(
  preset: Readonly<BotPreset>,
  clock: Readonly<ClockConfig> | null = null
): Record<string, string> {
  if (!preset.tuning) return {};
  const options: Record<string, string> = {};
  if (preset.tuning.threads) options.Threads = String(botThreads());
  if (preset.tuning.hash) options.Hash = String(botHashMb(clock?.category ?? null));
  return options;
}

/** Preset/variant options with the host-derived settings layered on top. */
function tunedOptions(
  preset: Readonly<BotPreset>,
  base: Readonly<Record<string, string>>,
  clock: Readonly<ClockConfig> | null
): Record<string, string> {
  return { ...base, ...botTuningOptions(preset, clock) };
}

/** Build the launch description for a binary or Stockfish bot seat. */
export function resolveBotLaunch(
  preset: Readonly<BotPreset>,
  dataDir: string,
  override?: string | null,
  platform: BotPlatform = hostBotPlatform(),
  capabilities: Readonly<BotCapabilities> = botCapabilities(),
  clock: Readonly<ClockConfig> | null = null
): BotLaunch {
  if (preset.kind === 'stockfish') {
    return {
      command: resolveStockfishPath(dataDir),
      args: [],
      uciOptions: tunedOptions(preset, preset.uciOptions ?? {}, clock)
    };
  }

  if (preset.kind === 'onnx') {
    throw new Error(`${preset.id} is an ONNX model, not a UCI engine.`);
  }

  const variant = selectBotVariant(preset, platform, capabilities);
  if (!variant) {
    throw new Error(`${preset.name} is not available on ${platform}.`);
  }

  const command = variantCommand(preset, variant, dataDir, override);
  const backend = backendCandidates(command, variant)[0];
  return {
    command,
    args: variantArgs(variant, dataDir, backend),
    uciOptions: tunedOptions(preset, variant.uciOptions ?? {}, clock)
  };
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

/**
 * Start an engine for a seat. Tries the preferred variant first (CUDA over CPU,
 * Metal over BLAS), then each installed fallback, and finally each backend the
 * binary reports, so a missing or broken graphics driver always falls back.
 */
export async function openBotSession(
  preset: Readonly<BotPreset>,
  rating: number,
  seed: number,
  dataDir: string,
  override?: string | null,
  log: (message: string) => void = () => {},
  clock: Readonly<ClockConfig> | null = null
): Promise<BotSession> {
  if (preset.kind === 'onnx') {
    // Loaded on demand so a server without the ONNX runtime never imports it.
    const { openMaiaOnnx } = await import('./maia.js');
    return openMaiaOnnx(preset, rating, seed, dataDir, override ?? null);
  }

  if (preset.kind === 'stockfish') {
    return BotEngine.start(resolveBotLaunch(preset, dataDir, null, undefined, undefined, clock));
  }

  const platform = hostBotPlatform();
  const capabilities = botCapabilities();
  const variants = usableVariantsFor(preset, platform, capabilities);
  if (variants.length === 0) {
    throw new Error(`${preset.name} is not available on ${platform}.`);
  }

  const failures: string[] = [];
  // A caller-supplied engine path only makes sense for the preferred variant;
  // its args belong to that build.
  const attempts = override ? variants.slice(0, 1) : variants;

  for (const variant of attempts) {
    if (!override && !variantInstalled(variant, dataDir)) {
      const missing = `${variant.executable || preset.id}: not installed`;
      failures.push(missing);
      log(`${preset.name}: ${missing}; trying the next option.`);
      continue;
    }

    let command: string;
    try {
      command = variantCommand(preset, variant, dataDir, override);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      failures.push(detail);
      log(`${preset.name}: ${detail}`);
      continue;
    }

    for (const backend of backendCandidates(command, variant)) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- fallbacks are tried in order
        const session = await BotEngine.start({
          command,
          args: variantArgs(variant, dataDir, backend),
          uciOptions: tunedOptions(preset, variant.uciOptions ?? {}, clock)
        });
        if (backend) log(`${preset.name}: using the ${backend} backend`);
        return session;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(
          `${variant.executable || command}${backend ? ` (${backend})` : ''}: ${detail}`
        );
        log(
          `${preset.name}: ${backend ?? 'default'} backend failed (${detail}); trying the next option.`
        );
      }
    }
  }

  throw new Error(`${preset.name} could not start. ${failures.join('; ')}`);
}
