import { createHash } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { FetchLike, FetchResponse } from '../shared/fetch.js';
import { isRecord } from '../shared/guards.js';
import { LICHESS_PUZZLE_RELEASE, type PuzzleRelease } from './release.js';

const TIMEOUT_MS = 15 * 60_000;
/** Per-segment retries; a finished segment is never re-fetched. */
const SEGMENT_ATTEMPTS = 3;
/**
 * Lichess throttles each connection, so a handful of parallel range requests
 * download the export several times faster than one stream. Kept low: this is a
 * once-a-day download, not a scraper.
 */
const DEFAULT_CONNECTIONS = 4;
const MAX_CONNECTIONS = 8;
/** Progress is recomputed from the part files, so report every few megabytes. */
const REPORT_BYTES = 2_000_000;

export interface PuzzleDownloadProgress {
  readonly receivedBytes: number;
  readonly totalBytes: number;
  readonly percent: number | null;
}

export interface PuzzleInstallerOptions {
  readonly dataDir: string;
  readonly release?: PuzzleRelease;
  readonly fetchImpl?: FetchLike;
  readonly log?: (message: string) => void;
  readonly onProgress?: (progress: Readonly<PuzzleDownloadProgress>) => void;
  readonly now?: () => number;
  /**
   * Parallel connections used while the release is downloadable in ranges. 1
   * falls back to a single stream. Capped at 8 to stay a polite client.
   */
  readonly connections?: number;
}

interface PuzzleManifest {
  readonly sourceUrl: string;
  readonly license: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly installedAt: number;
}

/** What the server told us about the release, via a HEAD probe. */
interface RemoteRelease {
  readonly bytes: number | null;
  readonly etag: string | null;
  readonly lastModified: string | null;
  readonly ranges: boolean;
}

/**
 * A resumable download plan. The release is replaced daily under the same URL,
 * so the plan records the validators it started from: a mismatch means the parts
 * on disk belong to a different file and must be discarded.
 */
interface DownloadPlan {
  readonly url: string;
  readonly etag: string | null;
  readonly lastModified: string | null;
  readonly bytes: number;
  readonly parts: number;
}

/** Result of fetching one segment; `ranges-ignored` means "fall back". */
type PartOutcome = 'done' | 'ranges-ignored';

/**
 * Downloads the compressed Lichess puzzle export into
 * `<data-dir>/puzzles/<release>/`. The file is streamed to a temporary path,
 * hashed, and renamed into place, so an interrupted download never leaves a
 * usable-looking partial file.
 *
 * The export is ~300 MB and Lichess throttles each connection, so the download
 * runs over a few parallel byte ranges when the server advertises them, and
 * keeps finished ranges on disk. A restart — or a server that drops a stream —
 * continues where it stopped instead of starting over.
 */
export class PuzzleInstaller {
  readonly release: PuzzleRelease;
  readonly directory: string;
  readonly filePath: string;
  readonly manifestPath: string;

  private readonly fetchImpl: FetchLike;
  private readonly log: (message: string) => void;
  private readonly onProgress: ((progress: Readonly<PuzzleDownloadProgress>) => void) | undefined;
  private readonly now: () => number;
  private readonly partialPath: string;
  private readonly connections: number;

  constructor(options: Readonly<PuzzleInstallerOptions>) {
    this.release = options.release ?? LICHESS_PUZZLE_RELEASE;
    this.directory = path.join(path.resolve(options.dataDir), 'puzzles', 'lichess');
    this.filePath = path.join(this.directory, this.release.file);
    this.manifestPath = path.join(this.directory, 'install.json');
    this.partialPath = path.join(this.directory, 'download.partial.json');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? (() => {});
    this.onProgress = options.onProgress;
    this.now = options.now ?? (() => Date.now());
    const requested = options.connections ?? DEFAULT_CONNECTIONS;
    this.connections = Number.isFinite(requested)
      ? Math.min(MAX_CONNECTIONS, Math.max(1, Math.trunc(requested)))
      : DEFAULT_CONNECTIONS;
  }

  /** True when a previous download finished and its size still matches. */
  isInstalled(): boolean {
    try {
      const manifest = this.readManifest();
      if (!manifest) return false;
      const stats = statSync(this.filePath);
      return stats.size === manifest.bytes && stats.size >= this.release.minBytes;
    } catch {
      return false;
    }
  }

  async install(): Promise<void> {
    mkdirSync(this.directory, { recursive: true });

    const { bytes, sha256 } = await this.download();
    this.writeManifest({
      sourceUrl: this.release.sourceUrl,
      license: this.release.license,
      bytes,
      sha256,
      installedAt: this.now()
    });

    this.log(`Puzzles: installed ${this.release.name} (${(bytes / 1_000_000).toFixed(1)} MB)`);
  }

  private readManifest(): PuzzleManifest | null {
    if (!existsSync(this.manifestPath)) return null;
    try {
      const value: unknown = JSON.parse(readFileSync(this.manifestPath, 'utf8'));
      if (!isRecord(value)) return null;
      const { bytes, sha256, installedAt } = value;
      if (
        typeof bytes !== 'number' ||
        typeof sha256 !== 'string' ||
        typeof installedAt !== 'number'
      ) {
        return null;
      }
      return {
        sourceUrl: typeof value.sourceUrl === 'string' ? value.sourceUrl : '',
        license: typeof value.license === 'string' ? value.license : '',
        bytes,
        sha256,
        installedAt
      };
    } catch {
      return null;
    }
  }

  private writeManifest(manifest: PuzzleManifest): void {
    const temporary = `${this.manifestPath}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    rmSync(this.manifestPath, { force: true });
    renameSync(temporary, this.manifestPath);
  }

  /**
   * Fetch the release, preferring a resumable parallel download. Falls back to a
   * single stream when the server does not advertise byte ranges, and to one
   * connection if it advertises them but ignores them.
   */
  private async download(): Promise<{ bytes: number; sha256: string }> {
    const remote = await this.probeRemote();
    const temporary = `${this.filePath}.tmp`;

    if (remote !== null && remote.bytes !== null && remote.ranges && this.connections > 1) {
      const plan = this.planFor(remote, this.connections);
      if (await this.downloadParts(plan)) {
        return this.publish(temporary, await this.assembleParts(plan, temporary));
      }
      this.log(`Puzzles: ${this.release.name} ignored byte ranges; downloading in one stream.`);
    }

    this.clearParts();
    return this.publish(temporary, await this.downloadWhole(remote, temporary));
  }

  /**
   * One stream for the whole file, for servers without range support. It cannot
   * resume, so an interrupted run starts over.
   */
  private async downloadWhole(
    remote: Readonly<RemoteRelease> | null,
    temporary: string
  ): Promise<string> {
    this.log(`Puzzles: downloading ${this.release.name}…`);
    const response = await this.fetchImpl(this.release.url, {
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status} for ${this.release.name}.`);
    }

    const total = remote?.bytes ?? contentLength(response) ?? 0;
    const hash = createHash('sha256');
    let received = 0;
    const meter = new Transform({
      transform: (chunk: Readonly<Buffer>, _encoding, callback: TransformCallback) => {
        hash.update(chunk);
        received += chunk.length;
        this.report(received, total);
        callback(null, chunk);
      }
    });

    await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(temporary));
    return hash.digest('hex');
  }

  /** Publish progress with a real total, so a slow download still looks alive. */
  private report(receivedBytes: number, totalBytes: number): void {
    this.onProgress?.({
      receivedBytes,
      totalBytes,
      percent:
        totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : null
    });
  }

  /** Size, validators, and range support of the release, or null if unknown. */
  private async probeRemote(): Promise<RemoteRelease | null> {
    try {
      const response = await this.fetchImpl(this.release.url, {
        method: 'HEAD',
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!response.ok) return null;
      const bytes = Number(header(response, 'content-length'));
      return {
        bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : null,
        etag: header(response, 'etag'),
        lastModified: header(response, 'last-modified'),
        ranges: (header(response, 'accept-ranges') ?? '').toLowerCase() === 'bytes'
      };
    } catch {
      // A server that refuses HEAD means one connection and no resume.
      return null;
    }
  }

  /**
   * Reuse the parts already on disk when they belong to this exact release, and
   * start clean when the daily rebuild changed it or the split changed.
   */
  private planFor(remote: RemoteRelease, parts: number): DownloadPlan {
    const existing = this.readPlan(remote);
    if (existing !== null && existing.parts === parts) return existing;

    this.clearParts();
    if (existing !== null) {
      this.log(`Puzzles: ${this.release.name} changed on the server; discarding partial bytes.`);
    }
    const plan: DownloadPlan = {
      url: this.release.url,
      etag: remote.etag,
      lastModified: remote.lastModified,
      bytes: remote.bytes ?? 0,
      parts
    };
    writeFileSync(this.partialPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
    return plan;
  }

  /** The plan on disk, but only when it describes the release we just probed. */
  private readPlan(remote: RemoteRelease): DownloadPlan | null {
    if (!existsSync(this.partialPath)) return null;
    try {
      const value: unknown = JSON.parse(readFileSync(this.partialPath, 'utf8'));
      if (!isRecord(value)) return null;
      const { url, etag, lastModified, bytes, parts } = value;
      if (
        url !== this.release.url ||
        etag !== remote.etag ||
        lastModified !== remote.lastModified ||
        bytes !== remote.bytes ||
        typeof parts !== 'number' ||
        !Number.isInteger(parts) ||
        parts < 1
      ) {
        return null;
      }
      return {
        url: this.release.url,
        etag: remote.etag,
        lastModified: remote.lastModified,
        bytes: remote.bytes ?? 0,
        parts
      };
    } catch {
      return null;
    }
  }

  /** Bytes already on disk, clamped so a stale part cannot overstate progress. */
  private downloadedBytes(plan: DownloadPlan): number {
    let total = 0;
    for (let index = 0; index < plan.parts; index += 1) {
      total += Math.min(this.existingSize(this.partPath(index)), segmentBytes(plan, index));
    }
    return total;
  }

  private partPath(index: number): string {
    return `${this.filePath}.part${index}`;
  }

  private existingSize(file: string): number {
    try {
      return statSync(file).size;
    } catch {
      return 0;
    }
  }

  /** Drop every part and the plan, so the next run starts from zero. */
  private clearParts(): void {
    const prefix = `${this.release.file}.part`;
    if (existsSync(this.directory)) {
      for (const entry of readdirSync(this.directory)) {
        if (entry.startsWith(prefix)) rmSync(path.join(this.directory, entry), { force: true });
      }
    }
    rmSync(this.partialPath, { force: true });
  }

  /**
   * Download every part in parallel. False means the server answered a ranged
   * request with the whole file, so the caller should fall back to one stream.
   */
  private async downloadParts(plan: Readonly<DownloadPlan>): Promise<boolean> {
    const done = this.downloadedBytes(plan);
    const target = `${megabytes(plan.bytes)} over ${plan.parts} connections`;
    this.log(
      done > 0
        ? `Puzzles: resuming ${this.release.name} at ${megabytes(done)} of ${target}…`
        : `Puzzles: downloading ${this.release.name}, ${target}…`
    );

    const indexes = Array.from({ length: plan.parts }, (_unused, index) => index);
    const outcomes = await Promise.all(indexes.map((index) => this.transferPart(index, plan)));
    if (outcomes.includes('ranges-ignored')) return false;

    const total = this.downloadedBytes(plan);
    if (total !== plan.bytes) {
      throw new Error(
        `${this.release.name} download is incomplete: ${megabytes(total)} of ${megabytes(plan.bytes)}.`
      );
    }
    this.report(total, plan.bytes);
    return true;
  }

  /** Fetch one byte range, resuming its part file and retrying dropped streams. */
  private async transferPart(
    index: number,
    plan: Readonly<DownloadPlan>
  ): Promise<PartOutcome> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- retries are sequential by design
        return await this.transferPartOnce(index, plan);
      } catch (error) {
        if (attempt >= SEGMENT_ATTEMPTS) throw error;
        // oxlint-disable-next-line no-await-in-loop -- back off before retrying
        await sleep(300 * attempt);
      }
    }
  }

  private async transferPartOnce(
    index: number,
    plan: Readonly<DownloadPlan>
  ): Promise<PartOutcome> {
    const target = this.partPath(index);
    const expected = segmentBytes(plan, index);
    const start = index * segmentLength(plan);
    const have = Math.min(this.existingSize(target), expected);
    if (have === expected) return 'done';

    // Always ask for the segment explicitly: a headerless request would return
    // the whole file and land it in part zero.
    const range = `bytes=${start + have}-${start + expected - 1}`;
    const response = await this.fetchImpl(this.release.url, {
      headers: { range },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status} for ${this.release.name}.`);
    }
    if (response.status !== 206) return 'ranges-ignored';

    let sinceReport = 0;
    const meter = new Transform({
      transform: (chunk: Readonly<Buffer>, _encoding, callback: TransformCallback) => {
        sinceReport += chunk.length;
        if (sinceReport >= REPORT_BYTES) {
          sinceReport = 0;
          this.report(this.downloadedBytes(plan), plan.bytes);
        }
        callback(null, chunk);
      }
    });

    await pipeline(
      Readable.fromWeb(response.body),
      meter,
      createWriteStream(target, have > 0 ? { flags: 'a' } : { flags: 'w' })
    );

    const written = this.existingSize(target);
    if (written !== expected) {
      throw new Error(
        `Puzzles: segment ${index + 1} of ${plan.parts} stopped at ${written} of ${expected} bytes.`
      );
    }
    return 'done';
  }

  /** Concatenate the finished parts into the temporary file, hashing as it goes. */
  private async assembleParts(plan: Readonly<DownloadPlan>, temporary: string): Promise<string> {
    rmSync(temporary, { force: true });
    const hash = createHash('sha256');
    const output = createWriteStream(temporary);
    // A transform is ended by the pipeline that uses it, so each part gets one.
    const digest = (): Transform =>
      new Transform({
        transform(chunk: Readonly<Buffer>, _encoding, callback: TransformCallback) {
          hash.update(chunk);
          callback(null, chunk);
        }
      });

    try {
      for (let index = 0; index < plan.parts; index += 1) {
        // oxlint-disable-next-line no-await-in-loop -- parts are joined in order
        await pipeline(createReadStream(this.partPath(index)), digest(), output, { end: false });
      }
      await new Promise<void>((resolve, reject) => {
        output.once('finish', resolve);
        output.once('error', reject);
        output.end();
      });
      return hash.digest('hex');
    } catch (error) {
      output.destroy();
      throw error;
    }
  }

  /** Refuse a truncated file, then move it into place and drop the parts. */
  private publish(temporary: string, sha256: string): { bytes: number; sha256: string } {
    const bytes = statSync(temporary).size;
    if (bytes < this.release.minBytes) {
      rmSync(temporary, { force: true });
      throw new Error(
        `${this.release.name} was only ${bytes} bytes; the download looks incomplete.`
      );
    }

    rmSync(this.filePath, { force: true });
    renameSync(temporary, this.filePath);
    this.clearParts();
    return { bytes, sha256 };
  }
}

/** Byte size of one segment when `plan.parts` splits the release evenly. */
function segmentLength(plan: Readonly<DownloadPlan>): number {
  return Math.ceil(plan.bytes / plan.parts);
}

/** Bytes in segment `index`; the last segment absorbs the remainder. */
function segmentBytes(plan: Readonly<DownloadPlan>, index: number): number {
  return Math.min(segmentLength(plan), plan.bytes - index * segmentLength(plan));
}

function contentLength(response: Readonly<FetchResponse>): number | null {
  const value = Number(header(response, 'content-length'));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Read a response header, treating a transport without headers as having none. */
function header(response: Readonly<FetchResponse>, name: string): string | null {
  return response.headers?.get(name)?.trim() ?? null;
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
