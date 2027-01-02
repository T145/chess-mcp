import type { Express } from 'express';

import { localExplorer } from '../../explorer/local.js';
import { normaliseExplorerFen } from '../../explorer/service.js';
import { UserError } from '../../errors.js';
import type { ExplorerPosition, ExplorerResponse } from '../../shared/explorer.js';
import type { ServerContext } from '../types.js';

/**
 * Game explorer for a position: master database statistics (Lichess) and the
 * same statistics from this app's saved games. A remote failure still answers
 * 200 with the local half, so the board stays useful offline.
 */
export function registerExplorerRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  app.get('/api/explorer', (req, res, next) => {
    void (async () => {
      try {
        const raw = typeof req.query.fen === 'string' ? req.query.fen : '';
        if (raw.trim().length === 0) throw new UserError('Pass a fen query parameter.');
        const fen = normaliseExplorerFen(raw);
        const local = localExplorer(ctx.store.list(), fen);
        if (req.query.source === 'local') {
          const body: ExplorerResponse = { masters: null, local, error: null };
          res.json(body);
          return;
        }

        let masters: ExplorerPosition | null = null;
        let error: string | null = null;
        try {
          masters = await ctx.explorer.masters(fen);
        } catch (failure) {
          error = failure instanceof Error ? failure.message : String(failure);
        }
        const body: ExplorerResponse = { masters, local, error };
        res.json(body);
      } catch (failure) {
        next(failure);
      }
    })();
  });
}
