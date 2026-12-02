import type { Express } from 'express';

import { parseBody, puzzleAttemptSchema } from '../schemas.js';
import { unavailablePuzzlesStatus, type ServerContext } from '../types.js';

const THEME_PATTERN = /^[A-Za-z0-9]{1,40}$/u;

/** Puzzle download status, manual retry, random selection, and move checking. */
export function registerPuzzleRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  const { puzzles } = ctx;

  app.get('/api/puzzles', (_req, res) => {
    res.json({ puzzles: puzzles?.statusInfo() ?? unavailablePuzzlesStatus() });
  });

  app.post('/api/puzzles/install', (_req, res) => {
    if (!puzzles) {
      res.status(503).json({ error: 'Puzzle training is not enabled on this server.' });
      return;
    }
    puzzles.retry();
    res.status(202).json({ puzzles: puzzles.statusInfo() });
  });

  app.get('/api/puzzles/next', (req, res) => {
    if (!puzzles) {
      res.status(503).json({ error: 'Puzzle training is not enabled on this server.' });
      return;
    }
    if (puzzles.statusInfo().phase !== 'ready') {
      res.status(503).json({ error: 'The puzzle index is not ready yet.' });
      return;
    }

    const rating = Number(req.query.rating);
    const theme = typeof req.query.theme === 'string' ? req.query.theme : '';
    const puzzle = puzzles.next({
      ...(Number.isInteger(rating) && rating > 0 && rating <= 3000 ? { rating } : {}),
      ...(THEME_PATTERN.test(theme) ? { theme } : {})
    });
    res.json({ puzzle });
  });

  app.post('/api/puzzles/:id/attempt', (req, res) => {
    if (!puzzles) {
      res.status(503).json({ error: 'Puzzle training is not enabled on this server.' });
      return;
    }
    const body = parseBody(puzzleAttemptSchema, req.body);
    res.json(puzzles.attempt(req.params.id, body.move, body.step));
  });
}
