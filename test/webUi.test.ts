import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';

import { serveWebUi } from '../src/server/web.js';

const createdDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-web-'));
  createdDirs.push(dir);
  return dir;
}

const INDEX_HTML = '<!doctype html><title>Chess MCP</title><div id="root"></div>';
const MARK_SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';

/**
 * Places the built UI is served from in practice. A hidden root is the one that
 * used to break: `send` rejects dot-prefixed path segments by default, so a
 * package installed under "~/.local/share/pnpm/..." answered 404 for its own
 * index.html. Every shape runs on every host.
 */
const INSTALL_ROOTS: readonly (readonly [string, readonly string[]])[] = [
  ['a plain', ['opt', 'chess-mcp', 'dist', 'web']],
  ['a hidden', ['.local', 'share', 'pnpm', 'global', 'chess-mcp', 'dist', 'web']],
  ['a spaced', ['Program Files', 'chess-mcp', 'dist', 'web']]
];

interface TestServer {
  base: string;
  close: () => Promise<void>;
}

/**
 * Mount the UI the way the server does: API routes first, so their 404 wins over
 * the SPA fallback, then the static build.
 */
async function startServer(webDist: string): Promise<TestServer | null> {
  const app = express();
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  if (!serveWebUi(app, webDist)) return null;

  const server = createServer((req, res) => {
    app(req, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  };
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('built web UI', { tags: ['integration'] }, () => {
  for (const [label, segments] of INSTALL_ROOTS) {
    it(`serves the SPA from ${label} install directory`, async () => {
      const webDist = path.join(tempDir(), ...segments);
      mkdirSync(path.join(webDist, 'marks'), { recursive: true });
      writeFileSync(path.join(webDist, 'index.html'), INDEX_HTML, 'utf8');
      writeFileSync(path.join(webDist, 'marks', 'mark-queen.svg'), MARK_SVG, 'utf8');

      const running = await startServer(webDist);
      expect(running).not.toBeNull();
      if (!running) throw new Error('the built UI was not mounted');

      try {
        const index = await fetch(`${running.base}/`);
        expect(index.status).toBe(200);
        expect(index.headers.get('content-type')).toContain('text/html');
        expect(await index.text()).toContain('Chess MCP');

        // Hashed bundles and public assets come from the static middleware.
        const mark = await fetch(`${running.base}/marks/mark-queen.svg`);
        expect(mark.status).toBe(200);
        expect(mark.headers.get('content-type')).toContain('image/svg+xml');

        // A client-side route reloads into the same document.
        const route = await fetch(`${running.base}/games/abc123`);
        expect(route.status).toBe(200);
        expect(await route.text()).toContain('Chess MCP');

        // API and MCP paths keep their own answers.
        const api = await fetch(`${running.base}/api/nope`);
        expect(api.status).toBe(404);
        expect(((await api.json()) as { error: string }).error).toBe('Not found');
        const mcp = await fetch(`${running.base}/mcp/nope`);
        expect(mcp.status).not.toBe(200);

        // Only GET falls back to the document; other verbs must not.
        const posted = await fetch(`${running.base}/games/abc123`, { method: 'POST' });
        expect(posted.status).toBe(404);
        expect(await posted.text()).not.toContain('Chess MCP');
      } finally {
        await running.close();
      }
    });
  }

  it('reports a missing build instead of mounting a broken UI', () => {
    const app = express();
    expect(serveWebUi(app, path.join(tempDir(), 'dist', 'web'))).toBe(false);
  });
});
