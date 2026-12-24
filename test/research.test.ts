import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { WebReader } from '../src/research/reader.js';
import type { FetchLike } from '../src/shared/fetch.js';

const createdDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-research-'));
  createdDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const ARTICLE =
  '<html><head><title>Ruy Lopez Origins</title>' +
  '<meta name="author" content="Ruy Lopez de Segura">' +
  '<meta property="og:site_name" content="Chess Archive">' +
  '<meta property="article:published_time" content="1561-01-01"></head>' +
  '<body><nav>Home | About</nav><article><h1>The Spanish Opening</h1>' +
  '<p>Named after the Spanish priest who analysed the line.</p>' +
  '<p>See the <a href="https://example.com/libro">original book</a>.</p></article>' +
  '<footer>Copyright</footer></body></html>';

function htmlResponse(html = ARTICLE): Response {
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

const PLAIN_TEXT_FETCH: FetchLike = () =>
  Promise.resolve(
    new Response('Plain notes about the Caro-Kann.\n', {
      headers: { 'content-type': 'text/plain; charset=utf-8' }
    })
  );

describe('WebReader', { tags: ['integration'] }, () => {
  it('reads a page into Markdown with its metadata', async () => {
    const calls: { url: string; headers: Readonly<Record<string, string>> }[] = [];
    const fetchImpl: FetchLike = (url, init) => {
      calls.push({ url, headers: init?.headers ?? {} });
      return Promise.resolve(htmlResponse());
    };
    const reader = new WebReader({ dataDir: tempDir(), fetchImpl });

    const result = await reader.read('https://example.com/ruy');

    expect(result.cached).toBe(false);
    expect(result.url).toBe('https://example.com/ruy');
    expect(result.title).toBe('Ruy Lopez Origins');
    expect(result.author).toBe('Ruy Lopez de Segura');
    expect(result.site).toBe('Chess Archive');
    expect(result.published).toBe('1561-01-01');
    expect(result.wordCount).toBeGreaterThan(0);
    expect(result.markdown).toContain('## The Spanish Opening');
    expect(result.markdown).toContain('[original book](https://example.com/libro)');
    // The navigation and footer boilerplate are gone.
    expect(result.markdown).not.toContain('Home | About');
    expect(result.markdown).not.toContain('Copyright');
    // The request asked for HTML, not a generic asset.
    expect(calls[0]?.url).toBe('https://example.com/ruy');
    expect(calls[0]?.headers.accept).toContain('text/html');
  });

  it('serves a repeated read from the disk cache, across readers', async () => {
    const dir = tempDir();
    const fetchImpl = vi.fn<FetchLike>(() => Promise.resolve(htmlResponse()));
    const reader = new WebReader({ dataDir: dir, fetchImpl });

    const first = await reader.read('https://example.com/ruy');
    const second = await reader.read('https://example.com/ruy');
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.markdown).toBe(first.markdown);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // A fresh reader over the same data directory finds the stored copy.
    const reopened = new WebReader({ dataDir: dir, fetchImpl });
    expect((await reopened.read('https://example.com/ruy')).cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(existsSync(path.join(dir, 'web-cache'))).toBe(true);
    expect(readdirSync(path.join(dir, 'web-cache'))).toHaveLength(1);
  });

  it('fetches the live page again when asked to refresh', async () => {
    const fetchImpl = vi.fn<FetchLike>(() => Promise.resolve(htmlResponse()));
    const reader = new WebReader({ dataDir: tempDir(), fetchImpl });

    await reader.read('https://example.com/ruy');
    const refreshed = await reader.read('https://example.com/ruy', { refresh: true });

    expect(refreshed.cached).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('fetches again once the cached copy expires', async () => {
    let clock = 1_000_000;
    const fetchImpl = vi.fn<FetchLike>(() => Promise.resolve(htmlResponse()));
    const reader = new WebReader({
      dataDir: tempDir(),
      fetchImpl,
      cacheTtlMs: 60_000,
      now: () => clock
    });

    await reader.read('https://example.com/ruy');
    clock += 59_000;
    expect((await reader.read('https://example.com/ruy')).cached).toBe(true);

    clock += 2_000;
    expect((await reader.read('https://example.com/ruy')).cached).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('takes plain text as its own Markdown', async () => {
    const reader = new WebReader({ dataDir: tempDir(), fetchImpl: PLAIN_TEXT_FETCH });

    const result = await reader.read('https://example.com/notes.txt');

    expect(result.title).toBe('');
    expect(result.author).toBeNull();
    expect(result.markdown).toBe('Plain notes about the Caro-Kann.');
    expect(result.wordCount).toBe(5);
  });

  it('truncates a page that exceeds the byte budget', async () => {
    const html =
      '<html><head><title>Long</title></head><body><article><h1>Heading</h1><p>' +
      'word '.repeat(200) +
      '</p></article></body></html>';
    const fetchImpl: FetchLike = () => Promise.resolve(htmlResponse(html));
    const reader = new WebReader({ dataDir: tempDir(), fetchImpl, maxHtmlBytes: 200 });

    const result = await reader.read('https://example.com/long');

    expect(result.markdown).toContain('[Page truncated at 200 bytes.]');
  });

  it('refuses what it cannot read', async () => {
    const reader = new WebReader({
      dataDir: tempDir(),
      fetchImpl: (url) => {
        if (url.endsWith('/missing')) return Promise.resolve(new Response('no', { status: 404 }));
        if (url.endsWith('/image.png')) {
          return Promise.resolve(
            new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
              headers: { 'content-type': 'image/png' }
            })
          );
        }
        return Promise.reject(new Error('socket hang up'));
      }
    });

    await expect(reader.read('ftp://example.com/file')).rejects.toThrow(/absolute http\(s\) URL/u);
    await expect(reader.read('not a url')).rejects.toThrow(/absolute http\(s\) URL/u);
    await expect(reader.read('https://example.com/missing')).rejects.toThrow(/HTTP 404/u);
    await expect(reader.read('https://example.com/image.png')).rejects.toThrow(
      /not a readable page/u
    );
    await expect(reader.read('https://example.com/broken')).rejects.toThrow(/Could not reach/u);
  });
});
