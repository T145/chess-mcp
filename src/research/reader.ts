/**
 * Reads a web page as clean Markdown: one fetch through the shared HTTP client,
 * Defuddle extraction, and a disk cache so a repeated read is free.
 */
import { Defuddle } from 'defuddle/node';
import { DOMParser } from 'linkedom';

import { UserError } from '../errors.js';
import type { FetchLike, FetchResponse } from '../shared/fetch.js';
import { httpFetch } from '../shared/http.js';
import { WebCache, type CachedRead } from './cache.js';

const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp; web-read)';
const ACCEPT = 'text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8,*/*;q=0.5';
/** HTML past this size is cut off before parsing; no article comes close. */
const MAX_HTML_BYTES = 5_000_000;

export interface WebReadResult extends CachedRead {
  /** True when the disk cache answered instead of the network. */
  readonly cached: boolean;
}

export interface WebReadOptions {
  /** Skip a fresh cached read and fetch the page again. */
  readonly refresh?: boolean;
}

export interface WebReaderOptions {
  readonly dataDir: string;
  /** Swap the transport in tests; defaults to the shared HTTP client. */
  readonly fetchImpl?: FetchLike;
  readonly now?: () => number;
  readonly cacheTtlMs?: number;
  readonly maxHtmlBytes?: number;
}

/** The reader surface the MCP tools use (easy to fake in tests). */
export type WebReaderRoutes = Pick<WebReader, 'read'>;

interface PageContent {
  readonly title: string;
  readonly author: string | null;
  readonly site: string | null;
  readonly published: string | null;
  readonly markdown: string;
  readonly wordCount: number;
}

function absoluteHttpUrl(input: string): string {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    throw new UserError('The URL must be an absolute http(s) URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UserError('The URL must be an absolute http(s) URL.');
  }
  return parsed.toString();
}

function trimmed(value: string): string | null {
  const text = value.trim();
  return text.length === 0 ? null : text;
}

/** Read the body as text, stopping at `maxBytes` so a huge page is never buffered whole. */
async function readText(
  response: Readonly<FetchResponse>,
  maxBytes: number
): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: await response.text(), truncated: false };

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let received = 0;
  let truncated = false;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- the response stream is consumed sequentially
    const read = await reader.read();
    if (read.done) break;
    chunks.push(Buffer.from(read.value));
    received += read.value.length;
    if (received >= maxBytes) {
      truncated = true;
      break;
    }
  }
  if (truncated) await reader.cancel();
  return {
    text: Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8'),
    truncated
  };
}

async function extractPage(
  html: string,
  url: string,
  maxBytes: number | null
): Promise<PageContent> {
  const document = new DOMParser().parseFromString(html, 'text/html');
  // `useAsync: false` keeps extraction local: no third-party fetch fallback.
  const page = await Defuddle(document, url, { markdown: true, useAsync: false });
  const markdown = page.content.trim();
  if (markdown.length === 0) throw new UserError(`No readable content was found at ${url}.`);
  return {
    title: page.title.trim(),
    author: trimmed(page.author),
    site: trimmed(page.site),
    published: trimmed(page.published),
    markdown:
      maxBytes === null
        ? markdown
        : `${markdown}\n\n[Page truncated at ${maxBytes.toLocaleString('en-US')} bytes.]`,
    wordCount: page.wordCount
  };
}

function plainText(text: string): PageContent {
  const markdown = text.trim();
  if (markdown.length === 0) throw new UserError('The page was empty.');
  return {
    title: '',
    author: null,
    site: null,
    published: null,
    markdown,
    wordCount: markdown.split(/\s+/u).length
  };
}

export class WebReader {
  private readonly cache: WebCache;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly maxHtmlBytes: number;

  constructor(options: Readonly<WebReaderOptions>) {
    this.now = options.now ?? (() => Date.now());
    this.cache = new WebCache({
      dataDir: options.dataDir,
      now: this.now,
      ...(options.cacheTtlMs === undefined ? {} : { ttlMs: options.cacheTtlMs })
    });
    this.fetchImpl = options.fetchImpl ?? httpFetch;
    this.maxHtmlBytes = options.maxHtmlBytes ?? MAX_HTML_BYTES;
  }

  /** Read `url` as Markdown, from the cache while the stored copy is fresh. */
  async read(url: string, options: Readonly<WebReadOptions> = {}): Promise<WebReadResult> {
    const target = absoluteHttpUrl(url);
    if (!options.refresh) {
      const cached = this.cache.get(target);
      if (cached) return { ...cached, cached: true };
    }

    const page = await this.fetchPage(target);
    const entry: CachedRead = { url: target, ...page, fetchedAt: this.now() };
    this.cache.put(entry);
    return { ...entry, cached: false };
  }

  private async fetchPage(url: string): Promise<PageContent> {
    let response: FetchResponse;
    try {
      response = await this.fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT, accept: ACCEPT }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new UserError(`Could not reach ${url}: ${message}`);
    }
    if (!response.ok) throw new UserError(`The page answered HTTP ${response.status}: ${url}`);

    const contentType = (response.headers?.get('content-type') ?? '').toLowerCase();
    const isHtml = contentType.includes('html');
    if (!isHtml && contentType !== '' && !contentType.startsWith('text/plain')) {
      throw new UserError(`The URL is not a readable page (content-type: ${contentType}): ${url}`);
    }

    const { text, truncated } = await readText(response, this.maxHtmlBytes);
    return isHtml ? extractPage(text, url, truncated ? this.maxHtmlBytes : null) : plainText(text);
  }
}
