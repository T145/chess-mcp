import type { Express, Request, Response } from 'express';

import { baseBoardCatalog } from '../../shared/boardCatalog.js';
import { basePieceThemeCatalog } from '../../shared/pieceThemes.js';
import {
  unavailableEngineStatus,
  unavailableOpeningsStatus,
  type ServerContext
} from '../types.js';

/**
 * Send cached plain text with a strong ETag, answering `304 Not Modified` when
 * the client already holds that version. Shared by the book and catalog routes.
 */
function sendTextWithEtag(
  req: Request,
  res: Response,
  text: string,
  etag: string | null,
  notReady: string
): void {
  if (!text) {
    res.status(503).json({ error: notReady });
    return;
  }

  if (etag) {
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    const ifNoneMatch = req.headers['if-none-match'];
    const candidates =
      typeof ifNoneMatch === 'string' ? ifNoneMatch.split(',').map((value) => value.trim()) : [];
    if (candidates.includes(etag)) {
      res.status(304).end();
      return;
    }
  }

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(text);
}

/** Health, engine, piece themes, boards, and the opening book/catalog. */
export function registerSystemRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  const { store, review, pieceThemes, boards, openings } = ctx;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, games: store.list().length });
  });

  app.get('/api/engine', (_req, res) => {
    res.json({ engine: review?.engineStatus() ?? unavailableEngineStatus() });
  });

  app.post('/api/engine/install', (_req, res) => {
    if (!review) {
      res.status(503).json({ error: 'Engine review is not enabled on this server.' });
      return;
    }
    review.retryEngineInstall();
    res.status(202).json({ engine: review.engineStatus() });
  });

  app.get('/api/piece-themes', (_req, res) => {
    res.json(pieceThemes?.catalog() ?? basePieceThemeCatalog());
  });

  app.get('/piece-theme-assets/:pieceThemeId/:file', (req, res) => {
    const file = pieceThemes?.assetFile(req.params.pieceThemeId, req.params.file);
    if (!file) {
      res.status(404).json({ error: 'Piece-theme asset not found' });
      return;
    }
    // `send` answers 404 for any dot-prefixed path segment unless told otherwise,
    // and the data directory decides the path: Linux defaults to
    // "~/.local/share/chess-mcp", while CHESS_MCP_DATA_DIR or XDG_DATA_HOME can
    // put one on any platform. The path is built here from a known piece theme,
    // code, and extension — never from the request — so the dotfile filter
    // protects nothing, and the route is covered for every platform layout.
    res.sendFile(file, { dotfiles: 'allow' });
  });

  app.get('/api/boards', (_req, res) => {
    res.json(boards?.catalog() ?? baseBoardCatalog());
  });

  app.get('/board-assets/:file', (req, res) => {
    const boardThemeId = req.params.file.replace(/\.(?:png|jpg)$/u, '');
    const file = boards?.textureFile(boardThemeId);
    if (!file) {
      res.status(404).json({ error: 'Board texture not found' });
      return;
    }
    res.sendFile(file, { dotfiles: 'allow' });
  });

  app.get('/board-assets/:boardThemeId/:kind', (req, res) => {
    const file = boards?.boardArtFile(req.params.boardThemeId, req.params.kind);
    if (!file) {
      res.status(404).json({ error: 'Board artwork not found' });
      return;
    }
    res.sendFile(file, { dotfiles: 'allow' });
  });

  app.get('/background-assets/:backgroundId/game', (req, res) => {
    const file = boards?.gameBackgroundFile(req.params.backgroundId);
    if (!file) {
      res.status(404).json({ error: 'Board background not found' });
      return;
    }
    res.sendFile(file, { dotfiles: 'allow' });
  });

  app.get('/background-assets/:backgroundId', (req, res) => {
    const file = boards?.backgroundFile(req.params.backgroundId);
    if (!file) {
      res.status(404).json({ error: 'Board background not found' });
      return;
    }
    res.sendFile(file, { dotfiles: 'allow' });
  });

  app.get('/api/openings', (_req, res) => {
    res.json({ openings: openings?.statusInfo() ?? unavailableOpeningsStatus() });
  });

  app.get('/api/openings/book', (req, res) => {
    sendTextWithEtag(
      req,
      res,
      openings?.bookText() ?? '',
      openings?.etag() ?? null,
      'The opening book is not ready yet.'
    );
  });

  app.get('/api/openings/catalog', (req, res) => {
    sendTextWithEtag(
      req,
      res,
      openings?.catalogText?.() ?? '',
      openings?.catalogEtag?.() ?? null,
      'The opening catalog is not ready yet.'
    );
  });

  app.post('/api/openings/install', (_req, res) => {
    if (!openings) {
      res.status(503).json({ error: 'The opening book is not enabled on this server.' });
      return;
    }
    openings.retry();
    res.status(202).json({ openings: openings.statusInfo() });
  });
}
