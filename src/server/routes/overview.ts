import type { Express } from 'express';

import { UserError } from '../../errors.js';
import { isChessPlatform } from '../../shared/platforms.js';
import type { ChessPlatform } from '../../shared/protocol.js';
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

    const rawPlatform = typeof req.query.platform === 'string' ? req.query.platform : '';
    let platform: ChessPlatform | null = null;
    if (rawPlatform.length > 0) {
      if (!isChessPlatform(rawPlatform)) {
        throw new UserError(`Unknown platform "${rawPlatform}". Use chesscom or lichess.`);
      }
      platform = rawPlatform;
    }
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';

    void (async () => {
      try {
        const value = await overview.overview(profile.id, platform, { refresh });
        res.json({ overview: value });
      } catch (error) {
        next(error);
      }
    })();
  });
}
