import type { Express } from 'express';

import { AuthError } from '../../authError.js';
import type { GameStore } from '../../store.js';
import { actingToken, type CookieRequest } from '../session.js';
import { attachCoachSchema, coachMessageSchema, coachTokenSchema, parseBody } from '../schemas.js';
import type { ServerContext } from '../types.js';

/**
 * The caller must hold a seat in the game (a seat token, a session token whose
 * account holds the seat, or an open hotseat game). The coach agent itself is
 * not a seat and does not go through these routes.
 */
function requirePlayer(
  store: Readonly<GameStore>,
  req: Readonly<CookieRequest>,
  gameId: string,
  explicit: string | undefined
): void {
  // Hotseat games have two open seats and no seat token: anyone at the board
  // may use the coach, even while a session cookie is present.
  const game = store.get(gameId);
  if (game.seats.white.kind === 'open' && game.seats.black.kind === 'open') return;
  const token = actingToken(req, explicit);
  if (token) {
    store.playerSeat(gameId, token);
    return;
  }
  throw new AuthError('Sign in as a player in this game or pass its seat token to use the coach.');
}

/** The player's side of a game coach: attach, chat, and remove. */
export function registerCoachRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  const { coach, store } = ctx;

  app.get('/api/games/:id/coach', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    requirePlayer(store, req, req.params.id, token);
    res.json({ coach: coach.state(req.params.id) });
  });

  app.post('/api/games/:id/coach', (req, res) => {
    const body = parseBody(attachCoachSchema, req.body);
    requirePlayer(store, req, req.params.id, body.token);
    res.json({ coach: coach.attach(req.params.id, body) });
  });

  app.delete('/api/games/:id/coach', (req, res) => {
    const body = parseBody(coachTokenSchema, req.body);
    requirePlayer(store, req, req.params.id, body.token);
    coach.detach(req.params.id);
    res.json({ coach: null });
  });

  app.post('/api/games/:id/coach/messages', (req, res) => {
    const body = parseBody(coachMessageSchema, req.body);
    requirePlayer(store, req, req.params.id, body.token);
    res.json({ coach: coach.playerMessage(req.params.id, body.text) });
  });
}
