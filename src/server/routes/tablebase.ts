import type { Express } from 'express';

import { UserError } from '../../errors.js';
import { normaliseTablebaseFen } from '../../tablebase/service.js';
import {
  pieceCount,
  TABLEBASE_MAX_PIECES,
  type TablebaseResponse
} from '../../shared/tablebase.js';
import type { ServerContext } from '../types.js';

/**
 * Endgame tablebase probe for the analysis board. Positions with more than
 * seven pieces answer 200 with `tablebase: null` and a reason, so the client
 * can tell "outside the tablebase" from a failed probe.
 */
export function registerTablebaseRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  app.get('/api/tablebase', (req, res, next) => {
    void (async () => {
      try {
        const raw = typeof req.query.fen === 'string' ? req.query.fen : '';
        if (raw.trim().length === 0) throw new UserError('Pass a fen query parameter.');
        const fen = normaliseTablebaseFen(raw);
        if (pieceCount(fen) > TABLEBASE_MAX_PIECES) {
          const body: TablebaseResponse = { tablebase: null, reason: 'more-than-seven-pieces' };
          res.json(body);
          return;
        }
        const body: TablebaseResponse = { tablebase: await ctx.tablebase.probe(fen) };
        res.json(body);
      } catch (failure) {
        next(failure);
      }
    })();
  });
}
