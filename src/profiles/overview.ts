/**
 * Player overview: reads a linked Chess.com or Lichess account's public profile
 * and recent finished games, then summarises ratings, results, openings, and
 * style. The analytics live in overviewAnalytics.ts; this file owns the remote
 * reads, link resolution, and the short cache.
 */
import { UserError } from '../errors.js';
import type { FetchLike, FetchResponse } from '../shared/fetch.js';
import { isFiniteNumber, isRecord } from '../shared/guards.js';
import { httpFetch } from '../shared/http.js';
import type { PlayerOverview, OverviewRating } from '../shared/overview.js';
import { PLATFORM_LABELS } from '../shared/platforms.js';
import type { ChessPlatform } from '../shared/protocol.js';
import type { PlatformRoutes } from './platforms.js';
import { buildPlayerOverview, type PlatformProfileStats } from './overviewAnalytics.js';
import type { ProfileRoutes } from './store.js';

const CHESSCOM_API = 'https://api.chess.com/pub/player';
const LICHESS_API = 'https://lichess.org/api/user';
const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp; overview)';
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1_000;
/** Recent finished games considered for the overview. */
const RECENT_GAMES = 50;

const CHESSCOM_RATINGS = [
  ['chess_bullet', 'bullet'],
  ['chess_blitz', 'blitz'],
  ['chess_rapid', 'rapid'],
  ['chess_daily', 'daily']
] as const;

const LICHESS_RATINGS = ['bullet', 'blitz', 'rapid', 'classical'] as const;

export interface PlayerOverviewOptions {
  readonly profiles: ProfileRoutes;
  /** Only the game listing is needed; PlatformService already parses PGNs. */
  readonly platforms: Pick<PlatformRoutes, 'listGames'>;
  /** Swap the transport in tests; defaults to the shared HTTP client. */
  readonly fetchImpl?: FetchLike;
  readonly now?: () => number;
  readonly cacheTtlMs?: number;
}

/** The overview surface the HTTP API and MCP tools use (easy to fake in tests). */
export interface PlayerOverviewRoutes {
  /**
   * The signed-in account's overview for one linked platform (the first link
   * when omitted). `refresh` bypasses the short in-memory cache.
   */
  overview(
    profileId: string,
    platform?: ChessPlatform | null,
    options?: Readonly<{ refresh?: boolean }>
  ): Promise<PlayerOverview>;
}

function textValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function httpUrl(value: unknown): string | null {
  const text = textValue(value);
  if (text === null) return null;
  try {
    const parsed = new URL(text);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? text : null;
  } catch {
    return null;
  }
}

function recordCount(record: unknown, key: string): number | null {
  if (!isRecord(record)) return null;
  const value = record[key];
  return isFiniteNumber(value) && value >= 0 ? value : null;
}

/** Pull the played time controls and records out of Chess.com's stats payload. */
function chessComRatings(raw: unknown): OverviewRating[] {
  if (!isRecord(raw)) return [];
  const ratings: OverviewRating[] = [];
  for (const [key, type] of CHESSCOM_RATINGS) {
    const entry = raw[key];
    if (!isRecord(entry)) continue;
    const last = entry.last;
    if (!isRecord(last) || !isFiniteNumber(last.rating)) continue;
    const best =
      isRecord(entry.best) && isFiniteNumber(entry.best.rating) ? entry.best.rating : null;
    const wins = recordCount(entry.record, 'win');
    const draws = recordCount(entry.record, 'draw');
    const losses = recordCount(entry.record, 'loss');
    const games = wins !== null && draws !== null && losses !== null ? wins + draws + losses : 0;
    if (games === 0) continue;
    ratings.push({ type, rating: last.rating, best, games, wins, draws, losses });
  }
  return ratings;
}

/** Pull the played time controls out of Lichess's user payload. */
function lichessRatings(perfs: unknown): OverviewRating[] {
  if (!isRecord(perfs)) return [];
  const ratings: OverviewRating[] = [];
  for (const type of LICHESS_RATINGS) {
    const entry = perfs[type];
    if (!isRecord(entry) || !isFiniteNumber(entry.rating)) continue;
    const games = isFiniteNumber(entry.games) ? entry.games : 0;
    if (games === 0) continue;
    ratings.push({
      type,
      rating: entry.rating,
      best: null,
      games,
      wins: null,
      draws: null,
      losses: null
    });
  }
  return ratings;
}

export class PlayerOverviewService implements PlayerOverviewRoutes {
  private readonly profiles: ProfileRoutes;
  private readonly platforms: Pick<PlatformRoutes, 'listGames'>;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly cacheTtlMs: number;
  private readonly cache = new Map<
    string,
    { readonly value: PlayerOverview; readonly at: number }
  >();

  constructor(options: Readonly<PlayerOverviewOptions>) {
    this.profiles = options.profiles;
    this.platforms = options.platforms;
    this.fetchImpl = options.fetchImpl ?? httpFetch;
    this.now = options.now ?? (() => Date.now());
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  }

  async overview(
    profileId: string,
    platform: ChessPlatform | null = null,
    options: Readonly<{ refresh?: boolean }> = {}
  ): Promise<PlayerOverview> {
    const profile = this.profiles.get(profileId);
    const links = this.profiles.links(profileId);
    if (links.length === 0) {
      throw new UserError(
        'Link a Chess.com or Lichess account in your profile to see your player overview.'
      );
    }
    const link = platform === null ? links[0] : links.find((entry) => entry.platform === platform);
    if (!link) {
      const label = platform === null ? 'Chess.com or Lichess' : PLATFORM_LABELS[platform];
      throw new UserError(
        `No ${label} account is linked. Link one in your profile to see your player overview.`
      );
    }

    const key = `${profileId}:${link.platform}`;
    const now = this.now();
    const cached = this.cache.get(key);
    if (!options.refresh && cached && now - cached.at < this.cacheTtlMs) return cached.value;

    const [stats, listing] = await Promise.all([
      this.fetchStats(link.platform, link.username),
      this.platforms.listGames(profileId, link.platform, RECENT_GAMES)
    ]);
    const value = buildPlayerOverview({
      profileId: profile.id,
      platform: link.platform,
      username: listing.username || link.username,
      profile: stats,
      games: listing.games,
      now
    });
    this.cache.set(key, { value, at: now });
    return value;
  }

  private fetchStats(platform: ChessPlatform, username: string): Promise<PlatformProfileStats> {
    return platform === 'chesscom' ? this.chessComStats(username) : this.lichessStats(username);
  }

  private async chessComStats(username: string): Promise<PlatformProfileStats> {
    const encoded = encodeURIComponent(username);
    const [player, stats] = await Promise.all([
      this.json(`${CHESSCOM_API}/${encoded}`),
      this.json(`${CHESSCOM_API}/${encoded}/stats`)
    ]);
    if (!isRecord(player)) {
      throw new UserError(`Chess.com user "${username}" was not found.`);
    }
    return {
      name: textValue(player.name),
      avatarUrl: httpUrl(player.avatar),
      joinedAt: isFiniteNumber(player.joined) ? player.joined * 1_000 : null,
      ratings: chessComRatings(stats)
    };
  }

  private async lichessStats(username: string): Promise<PlatformProfileStats> {
    const user = await this.json(`${LICHESS_API}/${encodeURIComponent(username)}`);
    if (!isRecord(user)) {
      throw new UserError(`Lichess user "${username}" was not found.`);
    }
    return {
      name: textValue(user.username),
      avatarUrl: null,
      joinedAt: isFiniteNumber(user.createdAt) ? user.createdAt : null,
      ratings: lichessRatings(user.perfs)
    };
  }

  private async json(url: string): Promise<unknown> {
    let response: FetchResponse;
    try {
      response = await this.fetchImpl(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new UserError(`Could not reach the platform API: ${detail}`);
    }
    if (!response.ok) {
      if (response.status === 404) return null;
      throw new UserError(`The platform API answered HTTP ${response.status}.`);
    }
    try {
      return JSON.parse(await response.text()) as unknown;
    } catch {
      throw new UserError('The platform API returned unreadable data.');
    }
  }
}
