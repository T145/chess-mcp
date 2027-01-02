import type { Express } from 'express';

import { platformQuery } from '../query.js';
import { requireSession } from '../session.js';
import type { ServerContext } from '../types.js';

/** Personalized training plan for the signed-in account's linked platform account. */
export function registerTrainingRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  app.get('/api/training-plan', (req, res, next) => {
    const training = ctx.training;
    if (!training) {
      res.status(503).json({ error: 'Training plans are not enabled on this server.' });
      return;
    }
    const profile = requireSession(ctx.profiles, req);
    const query = platformQuery(req);

    void (async () => {
      try {
        const plan = await training.plan(profile.id, query.platform, { refresh: query.refresh });
        res.json({ plan });
      } catch (error) {
        next(error);
      }
    })();
  });
}
