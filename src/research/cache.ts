/**
 * Disk cache for finished page reads: one JSON file per URL under
 * `<data-dir>/web-cache/`, so a repeated research read costs a file read
 * instead of a download and another parse.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from '../shared/guards.js';

/** How long a cached read answers without asking the server again. */
const DEFAULT_TTL_MS = 24 * 60 * 60_000;

/** One finished read: the extracted Markdown and the metadata beside it. */
export interface CachedRead {
  readonly url: string;
  readonly title: string;
  readonly author: string | null;
  readonly site: string | null;
  readonly published: string | null;
  readonly markdown: string;
  readonly wordCount: number;
  readonly fetchedAt: number;
}

interface WebCacheOptions {
  readonly dataDir: string;
  readonly ttlMs?: number;
  readonly now?: () => number;
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Validate a stored read; anything unexpected is treated as a miss. */
function parseRead(value: unknown): CachedRead | null {
  if (!isRecord(value)) return null;
  const { url, title, markdown, wordCount, fetchedAt } = value;
  if (typeof url !== 'string' || typeof title !== 'string' || typeof markdown !== 'string') {
    return null;
  }
  if (typeof wordCount !== 'number' || typeof fetchedAt !== 'number') return null;
  return {
    url,
    title,
    author: nullableString(value.author),
    site: nullableString(value.site),
    published: nullableString(value.published),
    markdown,
    wordCount,
    fetchedAt
  };
}

export class WebCache {
  readonly root: string;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: Readonly<WebCacheOptions>) {
    this.root = path.join(path.resolve(options.dataDir), 'web-cache');
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.now = options.now ?? (() => Date.now());
  }

  /** The stored read for `url` while it is still fresh, otherwise null. */
  get(url: string): CachedRead | null {
    const file = this.fileFor(url);
    if (!existsSync(file)) return null;
    try {
      const entry = parseRead(JSON.parse(readFileSync(file, 'utf8')) as unknown);
      if (!entry || entry.url !== url) return null;
      return this.now() - entry.fetchedAt >= this.ttlMs ? null : entry;
    } catch {
      return null;
    }
  }

  /** Store a read atomically, so an interrupted write never looks cached. */
  put(entry: Readonly<CachedRead>): void {
    mkdirSync(this.root, { recursive: true });
    const file = this.fileFor(entry.url);
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
    rmSync(file, { force: true });
    renameSync(temporary, file);
  }

  private fileFor(url: string): string {
    return path.join(this.root, `${createHash('sha256').update(url).digest('hex')}.json`);
  }
}
