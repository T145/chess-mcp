import type { Express, NextFunction } from 'express';

import { AuthError } from '../../authError.js';
import { UserError } from '../../errors.js';
import { isBackgroundId, isBoardThemeId } from '../../shared/boardCatalog.js';
import { isChessPlatform } from '../../shared/platforms.js';
import { canonicalPieceThemeId, isPieceThemeId } from '../../shared/pieceThemes.js';
import {
  importGamesSchema,
  linkProfileSchema,
  parseBody,
  platformGamesSchema,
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

/** Forward an async route body's success or failure to Express. */
async function respondAsync<T>(
  work: () => Promise<T>,
  onValue: (value: T) => void,
  next: NextFunction
): Promise<void> {
  try {
    onValue(await work());
  } catch (error) {
    next(error);
  }
}

/** Reject edits to a profile other than the signed-in account's. */
function requireOwnProfile(actorId: string, requested: string): void {
  if (actorId !== requested.trim().toLowerCase()) {
    throw new AuthError('You can only edit your own profile.', 403);
  }
}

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
    const pieceTheme = profiles.pieceTheme(actor.id);
    res.json({
      pieceThemeId: pieceTheme === null ? null : canonicalPieceThemeId(pieceTheme),
      boardThemeId: profiles.boardTheme(actor.id),
      boardBackgroundId: profiles.background(actor.id)
    });
  });

  app.put('/api/preferences', (req, res) => {
    const actor = requireSession(profiles, req);
    const body = parseBody(preferencesSchema, req.body);
    const pieceThemeId =
      body.pieceThemeId === undefined || body.pieceThemeId === null
        ? body.pieceThemeId
        : canonicalPieceThemeId(body.pieceThemeId);
    if (pieceThemeId !== undefined && pieceThemeId !== null && !isPieceThemeId(pieceThemeId)) {
      throw new UserError(`Unknown piece theme "${pieceThemeId}".`);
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

    if (pieceThemeId !== undefined) profiles.setPieceTheme(actor.id, pieceThemeId);
    if (body.boardThemeId !== undefined) profiles.setBoardTheme(actor.id, body.boardThemeId);
    if (body.boardBackgroundId !== undefined) {
      profiles.setBackground(actor.id, body.boardBackgroundId);
    }

    const savedPieceTheme = profiles.pieceTheme(actor.id);
    res.json({
      pieceThemeId: savedPieceTheme === null ? null : canonicalPieceThemeId(savedPieceTheme),
      boardThemeId: profiles.boardTheme(actor.id),
      boardBackgroundId: profiles.background(actor.id)
    });
  });

  app.get('/api/profiles/:id/summary', (req, res) => {
    res.json({ profile: profiles.get(req.params.id) });
  });

  app.get('/api/profiles/:id', (req, res) => {
    const profile = profiles.get(req.params.id);
    res.json({ profile, games: store.gamesForProfile(profile.id) });
  });

  app.patch('/api/profiles/:id', (req, res) => {
    const actor = requireSession(profiles, req);
    requireOwnProfile(actor.id, req.params.id);
    const body = parseBody(updateProfileSchema, req.body);
    res.json({ profile: profiles.update(actor.id, body) });
  });

  app.post('/api/profiles/:id/links', (req, res, next) => {
    const actor = requireSession(profiles, req);
    requireOwnProfile(actor.id, req.params.id);
    const body = parseBody(linkProfileSchema, req.body);
    void respondAsync(
      () => ctx.platforms.link(actor.id, body.platform, body.username),
      ({ profile }) => {
        res.json({ profile });
      },
      next
    );
  });

  app.delete('/api/profiles/:id/links/:platform', (req, res) => {
    const actor = requireSession(profiles, req);
    requireOwnProfile(actor.id, req.params.id);
    const platform = req.params.platform;
    if (!isChessPlatform(platform)) {
      throw new UserError(`Unknown platform "${platform}". Use chesscom or lichess.`);
    }
    res.json({ profile: ctx.platforms.unlink(actor.id, platform) });
  });

  app.get('/api/profiles/:id/platform-games', (req, res, next) => {
    const actor = requireSession(profiles, req);
    requireOwnProfile(actor.id, req.params.id);
    const query = parseBody(platformGamesSchema, req.query);
    void respondAsync(
      () => ctx.platforms.listGames(actor.id, query.platform, query.count ?? 10),
      (list) => {
        res.json(list);
      },
      next
    );
  });

  app.post('/api/profiles/:id/import', (req, res, next) => {
    const actor = requireSession(profiles, req);
    requireOwnProfile(actor.id, req.params.id);
    const body = parseBody(importGamesSchema, req.body);
    void respondAsync(
      () => ctx.platforms.importGames(actor.id, body.platform, body.count ?? 10, body.games),
      (summary) => {
        res.json(summary);
      },
      next
    );
  });
}
