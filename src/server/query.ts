import { UserError } from '../errors.js';
import { isChessPlatform } from '../shared/platforms.js';
import type { ChessPlatform } from '../shared/protocol.js';

export interface PlatformQuery {
  /** The requested linked platform, or null to use the account's first link. */
  readonly platform: ChessPlatform | null;
  /** True when the caller asked to bypass the service's cache. */
  readonly refresh: boolean;
}

/** The slice of an Express request the query helper reads. */
export interface QueryRequest {
  readonly query: Readonly<Record<string, unknown>>;
}

/** Parse `platform` and `refresh` from a request query string. */
export function platformQuery(req: QueryRequest): PlatformQuery {
  const raw = typeof req.query.platform === 'string' ? req.query.platform : '';
  if (raw.length > 0 && !isChessPlatform(raw)) {
    throw new UserError(`Unknown platform "${raw}". Use chesscom or lichess.`);
  }
  return {
    platform: raw.length > 0 && isChessPlatform(raw) ? raw : null,
    refresh: req.query.refresh === '1' || req.query.refresh === 'true'
  };
}
