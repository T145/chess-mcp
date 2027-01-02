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
/** A body past this size is cut off before parsing; no article comes close. */
const MAX_BODY_BYTES = 5_000_000;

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
  readonly maxBytes?: number;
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

/**
 * Read the body as bytes, stopping at `maxBytes` so a huge page is never
 * buffered whole. Bytes rather than text because decoding has to wait for the
 * charset the server named in its Content-Type.
 */
async function readBytes(
  response: Readonly<FetchResponse>,
  maxBytes: number
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!response.body) {
    return { bytes: new Uint8Array(await response.arrayBuffer()), truncated: false };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let truncated = false;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- the response stream is consumed sequentially
    const read = await reader.read();
    if (read.done) break;
    chunks.push(read.value);
    received += read.value.length;
    if (received >= maxBytes) {
      truncated = true;
      break;
    }
  }
  if (truncated) await reader.cancel();
  return { bytes: Buffer.concat(chunks).subarray(0, maxBytes), truncated };
}

interface ContentType {
  /** Lowercased media type, e.g. `text/html`. */
  readonly mime: string;
  /** The charset parameter, or '' when the header named none. */
  readonly charset: string;
}

/** Split `text/html; charset=iso-8859-1` into its media type and charset. */
function parseContentType(header: string): ContentType {
  const [type = '', ...parameters] = header.split(';');
  const parameter = parameters
    .map((part) => part.trim())
    .find((part) => part.toLowerCase().startsWith('charset='));
  return {
    mime: type.trim().toLowerCase(),
    charset: (parameter?.slice('charset='.length).trim() ?? '').replace(/^"(.*)"$/u, '$1')
  };
}

/** Decode the body with the charset the server named; UTF-8 when it named none. */
function decodeBody(bytes: Readonly<Uint8Array>, charset: string): string {
  if (charset !== '') {
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch {
      // An unknown charset label is not worth failing the read over.
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** A body that opens like HTML, for a response whose Content-Type never arrived. */
function looksLikeHtml(text: string): boolean {
  const head = text.slice(0, 512).toLowerCase();
  return head.includes('<!doctype html') || head.includes('<html') || head.includes('<body');
}

/** The note appended when the body was cut off at the byte budget. */
function withTruncationNote(markdown: string, maxBytes: number): string {
  return `${markdown}\n\n[Page truncated at ${maxBytes.toLocaleString('en-US')} bytes.]`;
}

async function extractPage(html: string, url: string): Promise<PageContent> {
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
    markdown,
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
  private readonly maxBytes: number;

  constructor(options: Readonly<WebReaderOptions>) {
    this.now = options.now ?? (() => Date.now());
    this.cache = new WebCache({
      dataDir: options.dataDir,
      now: this.now,
      ...(options.cacheTtlMs === undefined ? {} : { ttlMs: options.cacheTtlMs })
    });
    this.fetchImpl = options.fetchImpl ?? httpFetch;
    this.maxBytes = options.maxBytes ?? MAX_BODY_BYTES;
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

    const { mime, charset } = parseContentType(response.headers?.get('content-type') ?? '');
    const declaredHtml = mime.includes('html');
    if (!declaredHtml && mime !== '' && !mime.startsWith('text/plain')) {
      throw new UserError(`The URL is not a readable page (content-type: ${mime}): ${url}`);
    }

    const { bytes, truncated } = await readBytes(response, this.maxBytes);
    const text = decodeBody(bytes, charset);
    // A server that sent no Content-Type still gets its HTML read as a page.
    const page =
      declaredHtml || (mime === '' && looksLikeHtml(text))
        ? await extractPage(text, url)
        : plainText(text);
    if (!truncated) return page;
    return { ...page, markdown: withTruncationNote(page.markdown, this.maxBytes) };
  }
}
