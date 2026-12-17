/**
 * Install and launch every pinned bot build this host can run.
 *
 * The unit suite proves the catalog *chooses* the right asset for a platform;
 * this proves the chosen asset actually downloads, passes its pinned SHA-256,
 * and answers a real UCI search. CI runs it on Windows, macOS, and Linux, which
 * is where a wrong asset name, a missing `chmod`, or a build that needs a newer
 * CPU would show up.
 *
 * Maia-3, Stockfish, and Leela are skipped on purpose: Maia is a 300 MB ONNX
 * model that never runs as a child process, Stockfish comes from the app's
 * managed engine install, and Leela's BT4 network is 382 MB with a CPU search
 * that takes seconds per move, which would dominate the job without testing
 * anything the variant-selection tests do not already cover.
 *
 * Usage: pnpm bots:check [--data-dir <path>]
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { Chess } from 'chess.js';

import { hostBotPlatform, installBots, isPresetInstalled } from '../src/bots/cache.js';
import { hostBotSearch, openBotSession } from '../src/bots/runtime.js';
import { BOT_PRESETS, goTokens, isPresetSupported, type BotPreset } from '../src/shared/bots.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
/** A cold start on a shared runner is slow; the search itself is the preset's. */
const MOVE_TIMEOUT_MS = 60_000;

const USAGE = `Check the pinned bot builds for this platform

Usage:
  pnpm bots:check [--data-dir <dir>]

Installs each bot build for the host, then starts it and plays one move from the
starting position. Without --data-dir a temporary directory is used and removed.`;

const SKIPPED = new Map<string, string>([
  ['maia3', 'an ONNX model, not a child process'],
  ['stockfish', "the app's managed engine, not a bot build"],
  ['lc0', 'a 382 MB network plus a slow CPU search; see the variant tests']
]);

/** True when `uci` is a legal move in `fen`, castling included as UCI spells it. */
export function isLegalUciMove(fen: string, uci: string): boolean {
  const chess = new Chess(fen);
  try {
    chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci.length > 4 ? { promotion: uci.slice(4, 5) } : {})
    });
    return true;
  } catch {
    return false;
  }
}

/** Install one preset's build for this host and make it play a move. */
async function checkPreset(preset: Readonly<BotPreset>, dataDir: string): Promise<void> {
  await installBots({
    dataDir,
    ids: [preset.id],
    log: (message) => {
      console.log(`  ${message}`);
    }
  });

  if (!isPresetInstalled(preset, dataDir)) {
    throw new Error('its files are not installed after installBots()');
  }

  const session = await openBotSession(
    preset,
    preset.defaultRating,
    1,
    dataDir,
    null,
    (message) => {
      console.log(`  ${message}`);
    }
  );
  try {
    const move = await session.move(
      START_FEN,
      goTokens(hostBotSearch(preset), null),
      MOVE_TIMEOUT_MS
    );
    if (!move) throw new Error('the engine returned no move');
    if (!isLegalUciMove(START_FEN, move)) {
      throw new Error(`${session.engineName} returned an illegal move: ${move}`);
    }
    console.log(`  ${session.engineName} plays ${move}`);
  } finally {
    await session.dispose();
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      'data-dir': { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false }
    },
    allowPositionals: false
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

  const explicitDir = values['data-dir'];
  const dataDir = explicitDir
    ? path.resolve(explicitDir)
    : mkdtempSync(path.join(tmpdir(), 'chess-mcp-bot-builds-'));
  const platform = hostBotPlatform();
  const failures: string[] = [];

  console.log(`Bot builds for ${platform} in ${dataDir}\n`);
  try {
    for (const preset of BOT_PRESETS) {
      const skip = SKIPPED.get(preset.id);
      if (skip !== undefined) {
        console.log(`skip ${preset.id}: ${skip}`);
        continue;
      }
      if (!isPresetSupported(preset, platform)) {
        console.log(`skip ${preset.id}: no build for ${platform}`);
        continue;
      }
      try {
        // oxlint-disable-next-line no-await-in-loop -- one engine at a time keeps memory and logs sane
        await checkPreset(preset, dataDir);
        console.log(`ok   ${preset.id}\n`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(`${preset.id}: ${detail}`);
        console.error(`FAIL ${preset.id}: ${detail}\n`);
      }
    }
  } finally {
    if (!explicitDir) rmSync(dataDir, { recursive: true, force: true });
  }

  if (failures.length > 0) {
    console.error(`${failures.length} bot build(s) failed:\n${failures.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('Every bot build for this platform installed and played a move.');
}

await main();
