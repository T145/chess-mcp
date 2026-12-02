import { randomInt } from 'node:crypto';

import type { Express } from 'express';

import { AuthError } from '../../authError.js';
import { newBotSeed } from '../../bots/random.js';
import { UserError } from '../../errors.js';
import {
  BOT_PRESETS,
  botDisplayName,
  findBotPreset,
  resolveBotRating,
  type BotPreset
} from '../../shared/bots.js';
import type { BotSeatRequest, Color, ReviewState } from '../../shared/protocol.js';
import { findTimeControlPreset, timeControlIds, toClockConfig } from '../../shared/timeControl.js';
import {
  createGameSchema,
  drawSchema,
  joinSeatSchema,
  moveSchema,
  parseBody,
  resignSchema,
  swapSeatsSchema
} from '../schemas.js';
import { actingToken, profileFromToken, sessionProfile } from '../session.js';
import type { ServerContext } from '../types.js';

/** Resolve a preset id from a request into a clock config (or null = untimed). */
function parseTimeControl(id: string | null | undefined): ReturnType<typeof toClockConfig> | null {
  if (id === null || id === undefined || id.trim() === '') return null;
  const preset = findTimeControlPreset(id);
  if (!preset) {
    throw new UserError(`Unknown time control "${id}". Use one of: ${timeControlIds()}.`);
  }
  return toClockConfig(preset);
}

/** The side opposite a claimed seat, or null for a game with no seat. */
function oppositeSeat(seat: Color | null): Color | null {
  if (seat === 'white') return 'black';
  if (seat === 'black') return 'white';
  return null;
}

function unavailableReviewState(gameId: string, moveCount: number): ReviewState {
  return {
    gameId,
    phase: 'failed',
    done: 0,
    total: moveCount + 1,
    review: null,
    error: 'Engine review is not enabled on this server.'
  };
}

/** Bot catalog plus all game lifecycle endpoints (create/join/move/review/delete). */
export function registerGameRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  const { store, profiles, review, bots } = ctx;

  app.get('/api/bots', (_req, res) => {
    res.json({
      bots: BOT_PRESETS.map((preset) => ({
        id: preset.id,
        name: preset.name,
        style: preset.style,
        ratingNote: preset.ratingNote,
        license: preset.license,
        source: preset.source,
        ratings: preset.ratings,
        defaultRating: preset.defaultRating,
        installed: bots?.installed(preset.id) ?? false
      }))
    });
  });

  app.get('/api/games', (_req, res) => {
    res.json({ games: store.list() });
  });

  app.get('/api/games/:id', (req, res) => {
    res.json({ game: store.getPublic(req.params.id) });
  });

  app.post('/api/games', (req, res) => {
    const body = parseBody(createGameSchema, req.body);
    const color: Color | 'none' =
      body.color === 'random' ? (randomInt(2) === 0 ? 'white' : 'black') : body.color;
    const timeControl = parseTimeControl(body.timeControl);
    const profile =
      profileFromToken(profiles, body.profileToken) ?? sessionProfile(profiles, req);

    // Validate every bot before anything is created: a rejected seat must not
    // leave an empty game behind.
    type PreparedBot = {
      preset: BotPreset;
      rating: number;
      seat: Color;
      seed?: number;
    };

    const prepareBot = (request: Readonly<BotSeatRequest>, seat: Color): PreparedBot => {
      if (!bots) {
        throw new UserError('Bots are disabled on this server (--no-bots).');
      }
      if (seat === color) throw new UserError('The bot cannot take your seat.');

      const preset = findBotPreset(request.presetId);
      if (!preset) {
        throw new UserError(
          `Unknown bot "${request.presetId}". Use one of: ${BOT_PRESETS.map((entry) => entry.id).join(', ')}.`
        );
      }
      if (!bots.installed(preset.id)) {
        throw new UserError(
          `${preset.name} is not installed. Run: pnpm bots install ${preset.id}`
        );
      }

      let rating: number;
      try {
        rating = resolveBotRating(preset, request.rating ?? null);
      } catch (error) {
        throw new UserError(error instanceof Error ? error.message : String(error));
      }
      return {
        preset,
        rating,
        seat,
        ...(request.seed === undefined ? {} : { seed: request.seed })
      };
    };

    if (body.bot && body.bots) {
      throw new UserError('Pass either "bot" (one bot) or "bots" (explicit seats), not both.');
    }

    const botSeats: PreparedBot[] = [];
    if (body.bots) {
      // Explicit bot seats make a game nobody plays: both sides are engines, so
      // there is no human seat to claim and the creator spectates.
      if (color !== 'none') {
        throw new UserError('A game with explicit "bots" needs color "none" (spectate).');
      }
      for (const request of body.bots) {
        if (!request.seat) {
          throw new UserError('Each entry in "bots" needs a seat ("white" or "black").');
        }
        botSeats.push(prepareBot(request, request.seat));
      }
      if (new Set(botSeats.map((entry) => entry.seat)).size !== botSeats.length) {
        throw new UserError('Each bot in "bots" must take a different seat.');
      }
    } else if (body.bot) {
      const seat = body.bot.seat ?? oppositeSeat(color === 'none' ? null : color);
      if (!seat) throw new UserError('Pass bot.seat when the game has no human seat.');
      botSeats.push(prepareBot(body.bot, seat));
    }

    const created = store.create({
      as: color,
      name: profile?.name ?? body.name,
      kind: 'human',
      timeControl,
      profileId: profile?.id ?? null
    });

    if (botSeats.length > 0) {
      // Fill Black first so a White bot is only scheduled once both seats exist.
      for (const seat of ['black', 'white'] as const) {
        const bot = botSeats.find((entry) => entry.seat === seat);
        if (!bot) continue;
        store.fillBotSeat(created.game.id, seat, {
          presetId: bot.preset.id,
          rating: bot.rating,
          seed: bot.seed ?? newBotSeed(),
          name: botDisplayName(bot.preset, bot.rating)
        });
      }
      res.status(201).json({ ...created, game: store.getPublic(created.game.id) });
      return;
    }

    res.status(201).json(created);
  });

  app.post('/api/games/:id/join', (req, res) => {
    const body = parseBody(joinSeatSchema, req.body);
    const profile =
      profileFromToken(profiles, body.profileToken) ?? sessionProfile(profiles, req);
    const joined = store.join(
      req.params.id,
      body.seat,
      profile?.name ?? body.name,
      'human',
      profile?.id ?? null
    );
    res.json(joined);
  });

  app.post('/api/games/:id/swap-seats', (req, res) => {
    const body = parseBody(swapSeatsSchema, req.body);
    const token = actingToken(req, body.token);
    if (!token) throw new AuthError('Sign in or pass a seat token to swap seats.');
    res.json(store.swapSeats(req.params.id, token));
  });

  app.post('/api/games/:id/moves', (req, res) => {
    const body = parseBody(moveSchema, req.body);
    const game = store.move(
      req.params.id,
      body.move,
      actingToken(req, body.token),
      body.note
    );
    res.json({ game });
  });

  app.post('/api/games/:id/draw', (req, res) => {
    const body = parseBody(drawSchema, req.body);
    const game = store.draw(
      req.params.id,
      body.action,
      actingToken(req, body.token),
      body.seat
    );
    res.json({ game });
  });

  app.post('/api/games/:id/resign', (req, res) => {
    const body = parseBody(resignSchema, req.body);
    const game = store.resign(req.params.id, actingToken(req, body.token), body.seat);
    res.json({ game });
  });

  app.get('/api/games/:id/review', (req, res) => {
    if (!review) {
      const game = store.getPublic(req.params.id);
      res.json({ review: unavailableReviewState(game.id, game.moves.length) });
      return;
    }
    res.json({ review: review.state(req.params.id) });
  });

  app.post('/api/games/:id/review', (req, res) => {
    if (!review) {
      res.status(503).json({ error: 'Engine review is not enabled on this server.' });
      return;
    }
    res.status(202).json({ review: review.start(req.params.id) });
  });

  app.delete('/api/games/:id', (req, res) => {
    store.delete(req.params.id);
    res.json({ ok: true });
  });
}

