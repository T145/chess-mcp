import type { Express } from 'express';

import { streamAnalysis } from '../../analysis/service.js';
import type { PositionAnalysis } from '../../shared/analysis.js';
import { analysisRequestSchema, parseBody } from '../schemas.js';
import type { ServerContext } from '../types.js';

/**
 * Position analysis for the web analysis board. The response is NDJSON: one
 * `{ analysis }` snapshot per depth step, so the board deepens while it is
 * viewed. Closing the request stops the engine search.
 */
export function registerAnalysisRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  app.post('/api/analysis', (req, res, next) => {
    const engine = ctx.engine;
    if (!engine) {
      res.status(503).json({ error: 'Position analysis is not enabled on this server.' });
      return;
    }
    const body = parseBody(analysisRequestSchema, req.body);

    const controller = new AbortController();
    res.on('close', () => {
      controller.abort();
    });

    let streaming = false;
    const send = (analysis: Readonly<PositionAnalysis>): void => {
      if (res.writableEnded || controller.signal.aborted) return;
      if (!streaming) {
        streaming = true;
        res.status(200);
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.flushHeaders();
      }
      res.write(`${JSON.stringify({ analysis })}\n`);
    };

    void (async () => {
      try {
        await streamAnalysis(engine, body, send, { signal: controller.signal });
        if (!res.writableEnded) res.end();
      } catch (error) {
        // Before the first snapshot nothing has been sent, so the normal error
        // handler can still answer with a status; afterwards just stop.
        if (!streaming) next(error);
        else if (!res.writableEnded) res.end();
      }
    })();
  });
}
