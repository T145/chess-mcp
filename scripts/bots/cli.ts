/**
 * `pnpm bots -- <command>` — the bot toolkit.
 *
 * list    show the catalog and what is installed
 * install download the pinned engines and the Maia ONNX model
 * play    claim a seat in a running chess-mcp game
 * match   play two bots against each other locally
 */
import path from 'node:path';
import { parseArgs } from 'node:util';

import { BOT_PRESETS, selectBotVariant } from '../../src/shared/bots.js';
import { resolveDataDir } from '../../src/shared/paths.js';
import {
  botCacheDir,
  botCapabilities,
  hasOnnxRuntime,
  hostBotPlatform,
  installBots,
  isPresetInstalled
} from '../../src/bots/cache.js';
import { matchCommand } from './match.js';
import { playCommand } from './play.js';

const USAGE = `Chess bots

Usage:
  pnpm bots -- list [--data-dir <dir>]
  pnpm bots -- install [id...] [--data-dir <dir>]
  pnpm bots -- play --bot <id> [--rating <n>] (--create <colour> | --game <id> --seat <colour>)
  pnpm bots -- match --white <id> --black <id> [--rating-white <n>] [--rating-black <n>]

Run with --help after a command for its options. Start the app first (pnpm dev or
pnpm start); "play" joins the same store the browser and MCP agents use.`;

function dataDirFrom(value: string | undefined): string {
  return value ? path.resolve(value) : resolveDataDir();
}

function listCommand(argv: readonly string[]): void {
  const { values } = parseArgs({
    args: [...argv],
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

  const dataDir = dataDirFrom(values['data-dir']);
  const platform = hostBotPlatform();
  const capabilities = botCapabilities();
  console.log(`Bots in ${botCacheDir(dataDir)}`);
  console.log(`ONNX runtime: ${hasOnnxRuntime() ? 'available' : 'missing (pnpm install)'}\n`);

  for (const preset of BOT_PRESETS) {
    const variant = selectBotVariant(preset, platform, capabilities);
    const status = variant
      ? isPresetInstalled(preset, dataDir, platform, capabilities)
        ? 'installed'
        : `missing (pnpm bots -- install ${preset.id})`
      : `not available on ${platform}`;
    console.log(`${preset.id}  ${status}`);
    console.log(`  ${preset.name} - ${preset.style}`);
    console.log(
      preset.ratings.length > 0
        ? `  ratings: ${preset.ratings.join(', ')}`
        : `  ${preset.ratingNote}`
    );
    if (variant?.external) console.log(`  uses ${variant.executable} from PATH`);
    console.log(`  ${preset.license} | ${preset.source}`);
  }

  console.log('\nInstall everything with: pnpm bots -- install');
}

async function installCommand(argv: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: {
      'data-dir': { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false }
    },
    allowPositionals: true
  });
  if (values.help) {
    console.log('pnpm bots -- install [id...] [--data-dir <dir>]');
    return;
  }

  await installBots({
    dataDir: dataDirFrom(values['data-dir']),
    ...(positionals.length > 0 ? { ids: positionals } : {}),
    log: (message) => {
      console.log(message);
    }
  });
  console.log('\nDone. Play with: pnpm bots -- play --bot maia3 --rating 1500 --create white');
}

const [command, ...rest] = process.argv.slice(2);

try {
  switch (command) {
    case 'list':
      listCommand(rest);
      break;
    case 'install':
      await installCommand(rest);
      break;
    case 'play':
      await playCommand(rest);
      break;
    case 'match':
      await matchCommand(rest);
      break;
    default:
      console.log(USAGE);
      if (command) process.exitCode = 1;
  }
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
