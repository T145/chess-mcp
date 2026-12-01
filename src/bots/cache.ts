/**
 * Engine cache for bots.
 *
 * Bots are engines too, so their files live under the same `<data-dir>/engine/`
 * tree as Stockfish and follow the same rules: each file is pinned by byte size
 * and SHA-256, written to a temporary path, verified, and only then moved into
 * place. Maia-3 is an ONNX model rather than a binary, but it is cached here the
 * same way and runs through onnxruntime-node.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import {
  BOT_PRESETS,
  usableVariantsFor,
  type BotAsset,
  type BotCapabilities,
  type BotPlatform,
  type BotPreset,
  type BotVariant
} from '../shared/bots.js';

const ATTEMPTS = 3;
const TIMEOUT_MS = 300_000;
const MANIFEST = 'install.json';

interface Manifest {
  /** Relative path -> SHA-256, for files kept as downloaded. */
  readonly assets: Readonly<Record<string, string>>;
  /** Archive name -> SHA-256, for archives that were extracted and deleted. */
  readonly extracted: Readonly<Record<string, string>>;
}

export interface InstallOptions {
  readonly dataDir: string;
  /** Preset ids to install; every preset in the catalog when omitted. */
  readonly ids?: readonly string[];
  readonly log: (message: string) => void;
  /** Override host detection in tests. */
  readonly platform?: BotPlatform;
  readonly capabilities?: Readonly<BotCapabilities>;
}

/** `<data-dir>/engine/bots`, beside the managed Stockfish download. */
export function botCacheDir(dataDir: string): string {
  return path.join(path.resolve(dataDir), 'engine', 'bots');
}

export function botCachePath(dataDir: string, file: string): string {
  return path.join(botCacheDir(dataDir), file);
}

/** The three platforms the bot catalog describes. */
export function hostBotPlatform(): BotPlatform {
  if (process.platform === 'win32') return 'win32';
  if (process.platform === 'darwin') return 'darwin';
  return 'linux';
}

/**
 * Resolve a bare command on PATH. On Windows, also checks NVIDIA's NVSMI folder
 * so an installed driver is recognized even when that directory is not on PATH.
 */
export function findOnPath(command: string): string | null {
  const withExtensions = !command.includes('.');
  const extensions =
    process.platform === 'win32'
      ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean)
      : [''];
  const names = withExtensions
    ? extensions.map((extension) =>
        process.platform === 'win32' ? `${command}${extension.toLowerCase()}` : `${command}${extension}`
      )
    : [command];

  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!directory) continue;
    for (const name of names) {
      const candidate = path.join(directory, name);
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {
        // Keep looking.
      }
    }
  }

  if (process.platform === 'win32' && process.env.ProgramFiles) {
    const nvsmi = path.join(process.env.ProgramFiles, 'NVIDIA Corporation', 'NVSMI', command);
    if (existsSync(nvsmi)) return nvsmi;
  }
  return null;
}

/** Detected once per process: the same host cannot grow a GPU mid-run. */
let cachedCapabilities: BotCapabilities | null = null;

/**
 * True when an NVIDIA driver can actually run the pinned CUDA 12 build.
 * Presence of nvidia-smi is not enough: the driver must also answer, and must
 * be at least the R525.60 (Linux) / R527.41 (Windows) baseline for CUDA 12.
 */
function nvidiaDriverAvailable(): boolean {
  const command = findOnPath(process.platform === 'win32' ? 'nvidia-smi.exe' : 'nvidia-smi');
  if (!command) return false;

  const result = spawnSync(
    command,
    ['--query-gpu=driver_version', '--format=csv,noheader'],
    { encoding: 'utf8', timeout: 5_000, windowsHide: true }
  );
  if (result.status !== 0) return false;

  const version = (result.stdout ?? '').split(/\r?\n/u)[0]?.trim() ?? '';
  const [majorText, minorText] = version.split('.');
  const major = Number(majorText);
  const minor = Number(minorText);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return false;

  if (process.platform === 'win32') {
    return major > 527 || (major === 527 && minor >= 41);
  }
  return major > 525 || (major === 525 && minor >= 60);
}

export function botCapabilities(): BotCapabilities {
  cachedCapabilities ??= { nvidia: nvidiaDriverAvailable() };
  return cachedCapabilities;
}

/**
 * True when the ONNX runtime is installed. It is an optional dependency, so a
 * platform without a prebuilt binary can still run everything except Maia.
 * Resolution is cached: the answer cannot change while the process runs.
 */
let onnxRuntimeAvailable: boolean | null = null;

export function hasOnnxRuntime(): boolean {
  if (onnxRuntimeAvailable === null) {
    try {
      createRequire(import.meta.url).resolve('onnxruntime-node');
      onnxRuntimeAvailable = true;
    } catch {
      onnxRuntimeAvailable = false;
    }
  }
  return onnxRuntimeAvailable;
}

function emptyManifest(): Manifest {
  return { assets: {}, extracted: {} };
}

function readManifest(root: string): Manifest {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(root, MANIFEST), 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return emptyManifest();
    const { assets, extracted } = parsed as Partial<Manifest>;
    return {
      assets: assets && typeof assets === 'object' ? { ...assets } : {},
      extracted: extracted && typeof extracted === 'object' ? { ...extracted } : {}
    };
  } catch {
    return emptyManifest();
  }
}

function writeManifest(root: string, manifest: Readonly<Manifest>): void {
  writeFileSync(path.join(root, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/** True when the asset is already on disk with the expected size and digest. */
function isAssetInstalled(
  root: string,
  asset: Readonly<BotAsset>,
  manifest: Readonly<Manifest>
): boolean {
  if (asset.extract) {
    if (manifest.extracted[asset.file] !== asset.sha256) return false;
    const directory = path.join(root, path.basename(asset.file, path.extname(asset.file)));
    return existsSync(directory);
  }

  const target = path.join(root, asset.file);
  try {
    return statSync(target).size === asset.bytes && manifest.assets[asset.file] === asset.sha256;
  } catch {
    return false;
  }
}

/** True when the variant's executable is present (cached or on PATH). */
function executableAvailable(variant: Readonly<BotVariant>, root: string): boolean {
  if (variant.external) return findOnPath(variant.executable) !== null;
  if (!variant.executable) return true;
  return existsSync(path.join(root, variant.executable));
}

/** True when this exact variant's files and executable are present. */
export function variantInstalled(
  variant: Readonly<BotVariant>,
  dataDir: string
): boolean {
  const root = botCacheDir(dataDir);
  const manifest = readManifest(root);
  if (!variant.assets.every((asset) => isAssetInstalled(root, asset, manifest))) return false;
  return executableAvailable(variant, root);
}

/**
 * True when any usable variant is installed. The preferred GPU build counts,
 * and so does a CPU fallback (so an app can still play if the driver is gone).
 */
export function isPresetInstalled(
  preset: Readonly<BotPreset>,
  dataDir: string,
  platform: BotPlatform = hostBotPlatform(),
  capabilities: Readonly<BotCapabilities> = botCapabilities()
): boolean {
  const variants = usableVariantsFor(preset, platform, capabilities);
  if (variants.length === 0) return false;
  if (preset.kind === 'onnx' && !hasOnnxRuntime()) return false;
  return variants.some((variant) => variantInstalled(variant, dataDir));
}

function extractZip(archive: string, destination: string): void {
  mkdirSync(destination, { recursive: true });
  // Windows 10+ and macOS ship bsdtar, which reads zip archives. On Linux the
  // user needs `bsdtar` (libarchive); GNU tar cannot open a zip.
  const result = spawnSync('tar', ['-xf', archive, '-C', destination], { stdio: 'ignore' });
  if (result.status !== 0) {
    throw new Error(
      `Could not extract ${path.basename(archive)}. This needs a tar that reads zip archives ` +
        '(bsdtar, included with Windows and macOS).'
    );
  }
}

/**
 * Stream a pinned asset to `target`, hashing as it goes.
 *
 * The 79M model is ~300 MB, so buffering it whole would double the install's
 * memory; this keeps the high-water mark at one stream chunk.
 */
async function downloadAsset(
  asset: Readonly<BotAsset>,
  target: string,
  attempt = 1
): Promise<void> {
  const hash = createHash('sha256');
  let received = 0;

  try {
    const response = await fetch(asset.url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status} for ${asset.url}`);
    }

    const hasher = new Transform({
      transform(chunk: Readonly<Buffer>, _encoding, callback) {
        hash.update(chunk);
        received += chunk.length;
        callback(null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(response.body), hasher, createWriteStream(target));
  } catch (error) {
    rmSync(target, { force: true });
    if (attempt >= ATTEMPTS) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not download ${asset.file}: ${message}`, { cause: error });
    }
    await new Promise((resolve) => { setTimeout(resolve, 300 * attempt); });
    return downloadAsset(asset, target, attempt + 1);
  }

  if (received !== asset.bytes) {
    rmSync(target, { force: true });
    throw new Error(`${asset.file} was ${received} bytes, expected ${asset.bytes}.`);
  }
  if (hash.digest('hex') !== asset.sha256) {
    rmSync(target, { force: true });
    throw new Error(`${asset.file} failed its SHA-256 checksum. Nothing was installed.`);
  }
}

async function installAsset(
  root: string,
  asset: Readonly<BotAsset>,
  manifest: Readonly<Manifest>,
  log: (message: string) => void
): Promise<Manifest> {
  log(`  downloading ${asset.file} (${(asset.bytes / 1_048_576).toFixed(1)} MB)...`);
  const temporary = path.join(root, `${asset.file}.tmp`);
  await downloadAsset(asset, temporary);

  try {
    const next: Manifest =
      asset.extract === 'zip'
        ? {
            assets: manifest.assets,
            extracted: { ...manifest.extracted, [asset.file]: asset.sha256 }
          }
        : {
            assets: { ...manifest.assets, [asset.file]: asset.sha256 },
            extracted: manifest.extracted
          };

    if (asset.extract === 'zip') {
      extractZip(temporary, path.join(root, path.basename(asset.file, path.extname(asset.file))));
    } else {
      const target = path.join(root, asset.file);
      rmSync(target, { force: true });
      renameSync(temporary, target);
      // A fetched macOS/Linux binary must stay executable after the move.
      if (process.platform !== 'win32') chmodSync(target, 0o755);
    }

    writeManifest(root, next);
    return next;
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Install one variant's assets. Throws when the variant cannot be made ready. */
async function installVariant(
  preset: Readonly<BotPreset>,
  variant: Readonly<BotVariant>,
  root: string,
  manifest: Readonly<Manifest>,
  seen: Set<string>,
  log: (message: string) => void
): Promise<Manifest> {
  if (variant.external && findOnPath(variant.executable) === null) {
    throw new Error(
      `${preset.name} needs "${variant.executable}" on PATH. Install it with your ` +
        `package manager or build it from source, then run ` +
        `pnpm bots install ${preset.id} again to fetch its network.`
    );
  }

  let next = manifest;
  for (const asset of variant.assets) {
    if (seen.has(asset.file)) continue;

    if (isAssetInstalled(root, asset, next)) {
      log(`  ${asset.file}: already installed`);
      seen.add(asset.file);
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- one download at a time keeps progress readable
    next = await installAsset(root, asset, next, log);
    seen.add(asset.file);
  }

  if (!executableAvailable(variant, root)) {
    throw new Error(`${preset.id}: ${variant.executable} is missing after install.`);
  }
  return next;
}

/** Install the requested presets (all of them by default). */
export async function installBots(options: Readonly<InstallOptions>): Promise<void> {
  const root = botCacheDir(options.dataDir);
  mkdirSync(root, { recursive: true });
  const platform = options.platform ?? hostBotPlatform();
  const capabilities = options.capabilities ?? botCapabilities();
  const explicit = options.ids !== undefined && options.ids.length > 0;

  const selected =
    options.ids && options.ids.length > 0
      ? BOT_PRESETS.filter((preset) => options.ids?.includes(preset.id))
      : BOT_PRESETS;
  if (selected.length === 0) {
    throw new Error(
      `No matching bots. Use one of: ${BOT_PRESETS.map((preset) => preset.id).join(', ')}.`
    );
  }

  let manifest = readManifest(root);
  const seen = new Set<string>();

  for (const preset of selected) {
    const variants = usableVariantsFor(preset, platform, capabilities);
    if (variants.length === 0) {
      const message = `${preset.name} (${preset.id}) is not available on ${platform}.`;
      if (explicit) throw new Error(message);
      options.log(`${message} Skipped.`);
      continue;
    }

    options.log(`${preset.name} (${preset.id})`);
    const failures: string[] = [];
    let ready = false;

    for (const variant of variants) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- variants are attempted in order
        manifest = await installVariant(
          preset,
          variant,
          root,
          manifest,
          seen,
          options.log
        );
        ready = true;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(detail);
        options.log(`  ${detail}`);
      }
    }

    if (!ready) {
      const message = `${preset.name} (${preset.id}) could not be installed. ${failures.join('; ')}`;
      if (explicit) throw new Error(message);
      options.log(`${message} Skipped.`);
      continue;
    }
    options.log('  ready');
  }
}

