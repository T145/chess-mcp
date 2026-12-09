import type { Express } from 'express';

import { AuthError } from '../../authError.js';
import { UserError } from '../../errors.js';
import { isBackgroundId, isBoardThemeId } from '../../shared/boards.js';
import { isPieceThemeId } from '../../shared/pieceThemes.js';
import {
  parseBody,
  preferencesSchema,
  signinSchema,
  signupSchema,
  updateProfileSchema
} from '../schemas.js';
import {
  clearSessionCookie,
  requireSession,
  sessionProfile,
  sessionTokenFrom,
  setSessionCookie
} from '../session.js';
import type { ServerContext } from '../types.js';

/** Accounts, sessions, display preferences, and profile reads/edits. */
export function registerAuthRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  const { profiles, store } = ctx;

  app.post('/api/auth/signup', (req, res) => {
    const body = parseBody(signupSchema, req.body);
    const auth = profiles.signup({
      username: body.username,
      password: body.password,
      ...(body.name ? { name: body.name } : {})
    });
    setSessionCookie(res, auth.sessionToken);
    res.status(201).json({ profile: auth.profile });
  });

  app.post('/api/auth/signin', (req, res) => {
    const body = parseBody(signinSchema, req.body);
    const auth = profiles.signin(body.username, body.password);
    setSessionCookie(res, auth.sessionToken);
    res.json({ profile: auth.profile });
  });

  app.post('/api/auth/signout', (req, res) => {
    const token = sessionTokenFrom(req);
    if (token) profiles.signout(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/session', (req, res) => {
    res.json({ profile: sessionProfile(profiles, req) });
  });

  app.get('/api/preferences', (req, res) => {
    const actor = requireSession(profiles, req);
    res.json({
      pieceThemeId: profiles.pieceTheme(actor.id),
      boardThemeId: profiles.boardTheme(actor.id),
      boardBackgroundId: profiles.background(actor.id)
    });
  });

  app.put('/api/preferences', (req, res) => {
    const actor = requireSession(profiles, req);
    const body = parseBody(preferencesSchema, req.body);
    if (body.pieceThemeId !== undefined && body.pieceThemeId !== null && !isPieceThemeId(body.pieceThemeId)) {
      throw new UserError(`Unknown piece theme "${body.pieceThemeId}".`);
    }
    if (
      body.boardThemeId !== undefined &&
      body.boardThemeId !== null &&
      !isBoardThemeId(body.boardThemeId)
    ) {
      throw new UserError(`Unknown board "${body.boardThemeId}".`);
    }
    if (
      body.boardBackgroundId !== undefined &&
      body.boardBackgroundId !== null &&
      !isBackgroundId(body.boardBackgroundId)
    ) {
      throw new UserError(`Unknown board background "${body.boardBackgroundId}".`);
    }

    if (body.pieceThemeId !== undefined) profiles.setPieceTheme(actor.id, body.pieceThemeId);
    if (body.boardThemeId !== undefined) profiles.setBoardTheme(actor.id, body.boardThemeId);
    if (body.boardBackgroundId !== undefined) {
      profiles.setBackground(actor.id, body.boardBackgroundId);
    }

    res.json({
      pieceThemeId: profiles.pieceTheme(actor.id),
      boardThemeId: profiles.boardTheme(actor.id),
      boardBackgroundId: profiles.background(actor.id)
    });
  });

  app.get('/api/profiles/:id', (req, res) => {
    const profile = profiles.get(req.params.id);
    res.json({ profile, games: store.gamesForProfile(profile.id) });
  });

  app.patch('/api/profiles/:id', (req, res) => {
    const actor = requireSession(profiles, req);
    if (actor.id !== req.params.id.trim().toLowerCase()) {
      throw new AuthError('You can only edit your own profile.', 403);
    }
    const body = parseBody(updateProfileSchema, req.body);
    res.json({ profile: profiles.update(actor.id, body) });
  });
}
