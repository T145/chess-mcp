import type { Response } from 'express';

import { AuthError } from '../authError.js';
import { UserError } from '../errors.js';
import type { ProfileRoutes } from '../profiles/store.js';
import type { PublicProfile } from '../shared/protocol.js';

const SESSION_COOKIE = 'chess_mcp_session';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;

/** The slice of an Express request the session helpers need. */
export interface CookieRequest {
  readonly headers: { readonly cookie?: string | undefined };
}

export function sessionTokenFrom(req: CookieRequest): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== SESSION_COOKIE) continue;
    const value = rest.join('=');
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** The account signed in by the request's session cookie, if any. */
export function sessionProfile(profiles: ProfileRoutes, req: CookieRequest): PublicProfile | null {
  const token = sessionTokenFrom(req);
  return token ? profiles.sessionProfile(token) : null;
}

export function requireSession(profiles: ProfileRoutes, req: CookieRequest): PublicProfile {
  const profile = sessionProfile(profiles, req);
  if (!profile) throw new AuthError('Sign in to continue.');
  return profile;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_MS
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** An explicit token wins; otherwise a signed-in browser uses its session. */
export function actingToken(req: CookieRequest, explicit: string | undefined): string | undefined {
  return explicit && explicit.length > 0 ? explicit : (sessionTokenFrom(req) ?? undefined);
}

/** Resolve an optional profile token to its profile, or null when absent. */
export function profileFromToken(
  profiles: ProfileRoutes,
  token: string | null | undefined
): PublicProfile | null {
  if (!token) return null;
  const profile = profiles.profileForToken(token);
  if (!profile) throw new UserError('Invalid profile token.');
  return profile;
}
