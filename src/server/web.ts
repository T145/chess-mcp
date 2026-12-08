import { existsSync } from 'node:fs';
import path from 'node:path';

import express, { type Express } from 'express';

/**
 * Serve the built single-page app from `webDist`, falling back to `index.html`
 * so client-side routes survive a reload. Returns false when the build is
 * missing, leaving the caller to explain how to produce it.
 *
 * The fallback sends an absolute path this process resolved itself, and `send`
 * reads any dot-prefixed path segment as a dotfile and answers 404 unless told
 * otherwise. That would 404 the whole UI when the package sits under a hidden
 * directory — a global pnpm install lands in "~/.local/share/pnpm/...", and the
 * npm path itself may be dot-prefixed — so the filter is disabled here. The
 * path never comes from the request, so nothing is exposed by doing so.
 *
 * `express.static` needs no such option: it hands `send` a root plus the
 * request-relative path, so only the request is checked for dotfiles.
 */
export function serveWebUi(app: Express, webDist: string): boolean {
  const indexHtml = path.join(webDist, 'index.html');
  if (!existsSync(indexHtml)) return false;

  app.use(express.static(webDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/mcp')) {
      next();
      return;
    }
    res.sendFile(indexHtml, { dotfiles: 'allow' });
  });
  return true;
}
