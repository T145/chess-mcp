import type { Express } from 'express';

import { platformQuery } from '../query.js';
import { requireSession } from '../session.js';
import type { ServerContext } from '../types.js';

/** Player overview for the signed-in account's linked Chess.com / Lichess account. */
export function registerOverviewRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  app.get('/api/overview', (req, res, next) => {
    const overview = ctx.overview;
    if (!overview) {
      res.status(503).json({ error: 'Player overview is not enabled on this server.' });
      return;
    }
    const profile = requireSession(ctx.profiles, req);
    const query = platformQuery(req);

    void (async () => {
      try {
        const value = await overview.overview(profile.id, query.platform, {
          refresh: query.refresh
        });
        res.json({ overview: value });
      } catch (error) {
        next(error);
      }
    })();
  });
}
