import type { Express } from 'express';

import type {
  DailyPuzzleCalendarResponse,
  PuzzleHintResponse,
  PuzzleHistoryResponse,
  PuzzleRatingResponse,
  PuzzleStatsResponse
} from '../../shared/puzzles.js';
import { parseBody, puzzleAttemptSchema, puzzleHintSchema, puzzleStatsSchema } from '../schemas.js';
import { requireSession, sessionProfile } from '../session.js';
import { unavailablePuzzlesStatus, type ServerContext } from '../types.js';

const THEME_PATTERN = /^[A-Za-z0-9]{1,40}$/u;

/** Puzzle download status, manual retry, random selection, and move checking. */
export function registerPuzzleRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  const { puzzles } = ctx;

  app.get('/api/puzzles', (_req, res) => {
    res.json({ puzzles: puzzles?.statusInfo() ?? unavailablePuzzlesStatus() });
  });

  app.get('/api/puzzles/rating', (req, res) => {
    // Anonymous and signed-in play both work; only signed-in accounts carry a rating.
    const profile = sessionProfile(ctx.profiles, req);
    const body: PuzzleRatingResponse = {
      rating: profile && puzzles?.rating ? puzzles.rating(profile.id) : null
    };
    res.json(body);
  });

  app.get('/api/puzzles/stats', (req, res) => {
    // Signed-in counters live on the server; signed-out browsers read their own.
    const profile = sessionProfile(ctx.profiles, req);
    const body: PuzzleStatsResponse = {
      stats: profile && puzzles?.stats ? puzzles.stats(profile.id) : null
    };
    res.json(body);
  });

  app.put('/api/puzzles/stats', (req, res) => {
    if (!puzzles) {
      res.status(503).json({ error: 'Puzzle training is not enabled on this server.' });
      return;
    }
    const profile = requireSession(ctx.profiles, req);
    const body = parseBody(puzzleStatsSchema, req.body);
    // Only a fresh account adopts the browser's counters; stored ones always win.
    res.json({ stats: puzzles.adoptStats ? puzzles.adoptStats(profile.id, body) : null });
  });

  app.post('/api/puzzles/stats/reset', (req, res) => {
    if (!puzzles) {
      res.status(503).json({ error: 'Puzzle training is not enabled on this server.' });
      return;
    }
    const profile = requireSession(ctx.profiles, req);
    res.json({ stats: puzzles.resetStats ? puzzles.resetStats(profile.id) : null });
  });

  app.get('/api/puzzles/history', (req, res) => {
    // Signed-out solvers keep history in localStorage, so the server answers
    // empty rather than refusing the read.
    const profile = sessionProfile(ctx.profiles, req);
    const limitParam = Number(req.query.limit);
    const limit =
      Number.isInteger(limitParam) && limitParam > 0 && limitParam <= 200 ? limitParam : undefined;
    const history = profile && puzzles?.history ? (puzzles.history(profile.id, limit) ?? []) : [];
    const body: PuzzleHistoryResponse = { history };
    res.json(body);
  });

  app.delete('/api/puzzles/history', (req, res) => {
    if (!puzzles?.clearHistory) {
      res.status(503).json({ error: 'Puzzle history is not enabled on this server.' });
      return;
    }
    const profile = requireSession(ctx.profiles, req);
    puzzles.clearHistory(profile.id);
    const body: PuzzleHistoryResponse = { history: [] };
    res.json(body);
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

    const ratingParam = Number(req.query.rating);
    let rating =
      Number.isInteger(ratingParam) && ratingParam > 0 && ratingParam <= 3000
        ? ratingParam
        : undefined;
    const theme = typeof req.query.theme === 'string' ? req.query.theme : '';
    // Signed-in accounts default to puzzles near their own rating and are served
    // the puzzles they have not rated yet before repeats.
    const profile = sessionProfile(ctx.profiles, req);
    if (rating === undefined && profile && puzzles.rating) {
      const own = puzzles.rating(profile.id);
      if (own) rating = Math.min(3000, Math.max(100, own.rating));
    }
    const puzzle = puzzles.next(
      {
        ...(rating === undefined ? {} : { rating }),
        ...(THEME_PATTERN.test(theme) ? { theme } : {})
      },
      profile?.id ?? null
    );
    res.json({ puzzle });
  });

  app.get('/api/puzzles/daily/calendar', (req, res) => {
    const profile = sessionProfile(ctx.profiles, req);
    const body: DailyPuzzleCalendarResponse = {
      days: puzzles?.dailyCalendar?.(profile?.id ?? null) ?? []
    };
    res.json(body);
  });

  app.get('/api/puzzles/daily', (req, res, next) => {
    const daily = puzzles?.daily?.bind(puzzles);
    if (!daily) {
      res.status(503).json({ error: 'Chess.com puzzles are not enabled on this server.' });
      return;
    }
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    void (async () => {
      try {
        res.json(
          await daily({
            ...(refresh ? { refresh: true } : {}),
            ...(date === undefined ? {} : { date })
          })
        );
      } catch (error) {
        next(error);
      }
    })();
  });

  app.get('/api/puzzles/random', (_req, res, next) => {
    const random = puzzles?.random?.bind(puzzles);
    if (!random) {
      res.status(503).json({ error: 'Chess.com puzzles are not enabled on this server.' });
      return;
    }
    void (async () => {
      try {
        res.json(await random());
      } catch (error) {
        next(error);
      }
    })();
  });

  app.post('/api/puzzles/:id/hint', (req, res) => {
    if (!puzzles?.hint) {
      res.status(503).json({ error: 'Puzzle hints are not enabled on this server.' });
      return;
    }
    const body = parseBody(puzzleHintSchema, req.body);
    // Hints are tracked per account or per client address, exactly like moves,
    // so the rating penalty follows the solver rather than the browser tab.
    const profile = sessionProfile(ctx.profiles, req);
    const clientKey = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const response: PuzzleHintResponse = {
      hint: puzzles.hint(req.params.id, body.step, profile?.id ?? null, clientKey)
    };
    res.json(response);
  });

  app.post('/api/puzzles/:id/attempt', (req, res) => {
    if (!puzzles) {
      res.status(503).json({ error: 'Puzzle training is not enabled on this server.' });
      return;
    }
    const body = parseBody(puzzleAttemptSchema, req.body);
    // Anonymous attempts are allowed but never rated; their solution progress is
    // tracked per client address so they cannot skip ahead either.
    const profile = sessionProfile(ctx.profiles, req);
    const clientKey = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    res.json(puzzles.attempt(req.params.id, body.move, body.step, profile?.id ?? null, clientKey));
  });
}
