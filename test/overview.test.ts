import { describe, expect, it, vi } from 'vitest';

import { UserError } from '../src/errors.js';
import { PlayerOverviewService } from '../src/profiles/overview.js';
import {
  analyzeGames,
  buildPlayerOverview,
  deriveStyle,
  type PlatformProfileStats
} from '../src/profiles/overviewAnalytics.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { FetchLike, FetchResponse } from '../src/shared/fetch.js';
import type {
  ChessPlatform,
  PlatformGameListResponse,
  PlatformGamePreview,
  ProfileLink
} from '../src/shared/protocol.js';

function preview(
  overrides: Partial<PlatformGamePreview> & Pick<PlatformGamePreview, 'white' | 'black' | 'result'>
): PlatformGamePreview {
  return {
    id: 'g1',
    platform: 'chesscom',
    whiteRating: null,
    blackRating: null,
    whiteAvatarUrl: null,
    blackAvatarUrl: null,
    playedAt: null,
    timeClass: 'blitz',
    opening: null,
    moveCount: 40,
    termination: 'Resignation',
    whiteRatingDiff: null,
    blackRatingDiff: null,
    url: null,
    fen: '8/8/8/8/8/8/8/8 w - - 0 1',
    importedGameId: null,
    ...overrides
  };
}

const ALICE_GAMES: readonly PlatformGamePreview[] = [
  preview({
    id: 'g1',
    white: 'Alice',
    black: 'Bob',
    result: '1-0',
    playedAt: 3_000,
    opening: 'Italian Game',
    moveCount: 30,
    termination: 'Resignation'
  }),
  preview({
    id: 'g2',
    white: 'Bob',
    black: 'Alice',
    result: '0-1',
    playedAt: 2_000,
    opening: 'Italian Game',
    moveCount: 40,
    termination: 'Checkmate'
  }),
  preview({
    id: 'g3',
    white: 'alice',
    black: 'Carol',
    result: '1/2-1/2',
    playedAt: 1_000,
    opening: 'Sicilian Defence',
    moveCount: 50,
    termination: 'Draw'
  }),
  preview({
    id: 'g4',
    white: 'Carol',
    black: 'Alice',
    result: '1-0',
    playedAt: 500,
    moveCount: 20,
    termination: 'Timeout'
  }),
  // Not Alice's game: it must not reach the summary at all.
  preview({ id: 'g5', white: 'Bob', black: 'Carol', result: '1-0', playedAt: 4_000 })
];

const CHESSCOM_STATS = {
  chess_blitz: {
    last: { rating: 1450 },
    best: { rating: 1500 },
    record: { win: 10, loss: 5, draw: 5 }
  },
  chess_bullet: {
    last: { rating: 1200 },
    best: { rating: 1250 },
    record: { win: 0, loss: 0, draw: 0 }
  }
};

const LICHESS_USER = {
  username: 'Alice',
  createdAt: 1_600_000_000_000,
  perfs: {
    bullet: { rating: 1500, games: 10 },
    blitz: { rating: 1800, games: 20 },
    rapid: { rating: 1700, games: 0 }
  }
};

function jsonResponse(value: unknown, status = 200): FetchResponse {
  return {
    ok: status < 400,
    status,
    body: null,
    headers: { get: () => null },
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    text: () => Promise.resolve(JSON.stringify(value))
  };
}

function textResponse(text: string, status: number): FetchResponse {
  return {
    ok: status < 400,
    status,
    body: null,
    headers: { get: () => null },
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    text: () => Promise.resolve(text)
  };
}

function link(platform: ChessPlatform, username = 'Alice'): ProfileLink {
  return {
    platform,
    username,
    rating: null,
    ratingType: null,
    avatarUrl: null,
    linkedAt: 1,
    updatedAt: 1
  };
}

const CHESSCOM_FETCH: FetchLike = (url) => {
  if (url.endsWith('/stats')) return Promise.resolve(jsonResponse(CHESSCOM_STATS));
  return Promise.resolve(
    jsonResponse({
      name: 'Alice A.',
      avatar: 'https://example.com/a.png',
      joined: 1_577_836_800
    })
  );
};

const LICHESS_FETCH: FetchLike = () => Promise.resolve(jsonResponse(LICHESS_USER));
const NOT_FOUND_FETCH: FetchLike = () => Promise.resolve(textResponse('{}', 404));
const FAILING_FETCH: FetchLike = () => Promise.resolve(textResponse('oops', 500));

function setup(
  fetchImpl: FetchLike,
  options: Readonly<{ now?: () => number; cacheTtlMs?: number }> = {}
) {
  const profiles = new ProfileStore();
  const auth = profiles.signup({ username: 'alice', password: 'correct horse' });
  const listGames = vi.fn<
    (
      profileId: string,
      platform: ChessPlatform,
      count?: number
    ) => Promise<PlatformGameListResponse>
  >(() =>
    Promise.resolve({
      platform: 'chesscom',
      username: 'Alice',
      games: ALICE_GAMES
    })
  );
  const service = new PlayerOverviewService({
    profiles,
    platforms: { listGames },
    fetchImpl,
    ...options
  });
  return { profiles, profileId: auth.profile.id, listGames, service };
}

describe('overview analytics', { tags: ['unit'] }, () => {
  it("summarises only the linked player's games, sorted newest first", () => {
    const analytics = analyzeGames(ALICE_GAMES, 'Alice');

    expect(analytics.totals).toEqual({ games: 4, wins: 2, draws: 1, losses: 1 });
    expect(analytics.winPct).toBe(50);
    expect(analytics.recentForm).toEqual(['W', 'W', 'D', 'L']);
    expect(analytics.resultByColor.white).toEqual({
      games: 2,
      wins: 1,
      draws: 1,
      losses: 0,
      winPct: 50
    });
    expect(analytics.resultByColor.black).toEqual({
      games: 2,
      wins: 1,
      draws: 0,
      losses: 1,
      winPct: 50
    });
    expect(analytics.openings).toEqual([
      { name: 'Italian Game', count: 2, winPct: 100 },
      { name: 'Sicilian Defence', count: 1, winPct: 0 }
    ]);
    expect(analytics.averageGameLength).toBe(35);
    expect(analytics.terminations).toEqual([
      { label: 'Checkmate', count: 1 },
      { label: 'Draw', count: 1 },
      { label: 'Resignation', count: 1 },
      { label: 'Timeout', count: 1 }
    ]);
  });

  it('caps recent form at ten games', () => {
    const many = Array.from({ length: 14 }, (_, index) =>
      preview({
        id: `g${String(index)}`,
        white: 'Alice',
        black: 'Bob',
        result: '1-0',
        playedAt: index
      })
    );

    expect(analyzeGames(many, 'Alice').recentForm).toHaveLength(10);
  });

  it('has no style read before any games are finished', () => {
    const analytics = analyzeGames([], 'Alice');

    expect(analytics.totals.games).toBe(0);
    expect(analytics.winPct).toBe(0);
    expect(analytics.averageGameLength).toBeNull();
    expect(analytics.openings).toEqual([]);
    expect(analytics.style.label).toBe('Newcomer');
  });
});

describe('player style heuristics', { tags: ['unit'] }, () => {
  const balancedColor = {
    white: { games: 5, wins: 3, draws: 1, losses: 1, winPct: 60 },
    black: { games: 5, wins: 3, draws: 0, losses: 2, winPct: 60 }
  };

  it('calls short, decisive games with a narrow repertoire a tactical attacker', () => {
    const style = deriveStyle({
      totals: { games: 10, wins: 6, draws: 1, losses: 3 },
      winPct: 60,
      averageGameLength: 25,
      topOpening: { name: 'Italian Game', count: 8, winPct: 62 },
      openingCount: 2,
      resultByColor: balancedColor
    });

    expect(style.label).toBe('Tactical attacker');
    expect(style.tags).toContain('short games');
    expect(style.tags).toContain('decisive games');
    expect(style.tags).toContain('narrow repertoire');
    expect(style.description).toContain('Plays short, tactical games');
    expect(style.description).toContain('wins 60% of recent games');
    expect(style.description).toContain('Italian Game');
  });

  it('calls long, drawish games a positional grinder', () => {
    const style = deriveStyle({
      totals: { games: 10, wins: 3, draws: 4, losses: 3 },
      winPct: 30,
      averageGameLength: 60,
      topOpening: { name: "Queen's Gambit", count: 3, winPct: 33 },
      openingCount: 4,
      resultByColor: balancedColor
    });

    expect(style.label).toBe('Positional grinder');
    expect(style.tags).toContain('long games');
    expect(style.tags).toContain('drawish');
  });

  it('calls a medium-length draw-heavy record a solid defender', () => {
    const style = deriveStyle({
      totals: { games: 10, wins: 3, draws: 4, losses: 3 },
      winPct: 30,
      averageGameLength: 40,
      topOpening: null,
      openingCount: 0,
      resultByColor: balancedColor
    });

    expect(style.label).toBe('Solid defender');
    expect(style.description).toContain('high draw rate');
  });

  it('separates opening specialists from versatile players', () => {
    const base = {
      totals: { games: 10, wins: 6, draws: 1, losses: 3 },
      winPct: 60,
      averageGameLength: 40,
      resultByColor: balancedColor
    };
    const specialist = deriveStyle({
      ...base,
      topOpening: { name: 'London System', count: 7, winPct: 60 },
      openingCount: 2
    });
    const versatile = deriveStyle({
      ...base,
      topOpening: { name: 'London System', count: 2, winPct: 50 },
      openingCount: 6
    });

    expect(specialist.label).toBe('Opening specialist');
    expect(specialist.tags).toContain('narrow repertoire');
    expect(versatile.label).toBe('Versatile all-rounder');
    expect(versatile.tags).toContain('varied openings');
  });

  it('flags a colour preference when one side clearly scores better', () => {
    const style = deriveStyle({
      totals: { games: 10, wins: 6, draws: 0, losses: 4 },
      winPct: 60,
      averageGameLength: 40,
      topOpening: null,
      openingCount: 0,
      resultByColor: {
        white: { games: 5, wins: 5, draws: 0, losses: 0, winPct: 100 },
        black: { games: 5, wins: 1, draws: 0, losses: 4, winPct: 20 }
      }
    });

    expect(style.label).toBe('Balanced club player');
    expect(style.tags).toContain('stronger with White');
  });

  it('assembles the full overview with the platform profile fields', () => {
    const profile: PlatformProfileStats = {
      name: 'Alice A.',
      avatarUrl: 'https://example.com/a.png',
      joinedAt: 1_600_000_000_000,
      ratings: [
        {
          type: 'blitz',
          rating: 1450,
          best: 1500,
          games: 20,
          wins: 10,
          draws: 5,
          losses: 5
        }
      ]
    };
    const overview = buildPlayerOverview({
      profileId: 'p1',
      platform: 'chesscom',
      username: 'Alice',
      profile,
      games: ALICE_GAMES,
      now: 999
    });

    expect(overview.profileId).toBe('p1');
    expect(overview.username).toBe('Alice');
    expect(overview.name).toBe('Alice A.');
    expect(overview.avatarUrl).toBe('https://example.com/a.png');
    expect(overview.ratings).toEqual(profile.ratings);
    expect(overview.totals.games).toBe(4);
    expect(overview.generatedAt).toBe(999);
    expect(overview.style.label).toBeTruthy();
  });
});

describe('player overview service', { tags: ['unit'] }, () => {
  it('rejects an account with no linked platform account', async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const { service, profileId } = setup(fetchImpl);

    await expect(service.overview(profileId)).rejects.toThrow(
      'Link a Chess.com or Lichess account in your profile to see your player overview.'
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects a platform that is not linked', async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const { profiles, profileId, service } = setup(fetchImpl);
    profiles.setLink(profileId, link('chesscom'));

    await expect(service.overview(profileId, 'lichess')).rejects.toThrow(/No Lichess account/u);
  });

  it('reads a Chess.com account and its recent games', async () => {
    const { profiles, profileId, listGames, service } = setup(CHESSCOM_FETCH);
    profiles.setLink(profileId, link('chesscom'));

    const overview = await service.overview(profileId);

    expect(overview.platform).toBe('chesscom');
    expect(overview.username).toBe('Alice');
    expect(overview.name).toBe('Alice A.');
    expect(overview.avatarUrl).toBe('https://example.com/a.png');
    expect(overview.joinedAt).toBe(1_577_836_800_000);
    expect(overview.ratings).toEqual([
      {
        type: 'blitz',
        rating: 1450,
        best: 1500,
        games: 20,
        wins: 10,
        draws: 5,
        losses: 5
      }
    ]);
    expect(overview.totals).toEqual({ games: 4, wins: 2, draws: 1, losses: 1 });
    expect(listGames).toHaveBeenCalledWith(profileId, 'chesscom', 50);
  });

  it('reads a Lichess account, which publishes no avatar or per-control records', async () => {
    const { profiles, profileId, service } = setup(LICHESS_FETCH);
    profiles.setLink(profileId, link('lichess'));

    const overview = await service.overview(profileId);

    expect(overview.platform).toBe('lichess');
    expect(overview.name).toBe('Alice');
    expect(overview.avatarUrl).toBeNull();
    expect(overview.joinedAt).toBe(1_600_000_000_000);
    expect(overview.ratings).toEqual([
      {
        type: 'bullet',
        rating: 1500,
        best: null,
        games: 10,
        wins: null,
        draws: null,
        losses: null
      },
      { type: 'blitz', rating: 1800, best: null, games: 20, wins: null, draws: null, losses: null }
    ]);
  });

  it('turns a missing user into an actionable error', async () => {
    const { profiles, profileId, service } = setup(NOT_FOUND_FETCH);
    profiles.setLink(profileId, link('chesscom', 'Ghost'));

    await expect(service.overview(profileId)).rejects.toThrow(
      'Chess.com user "Ghost" was not found.'
    );
  });

  it('surfaces a platform API failure as a UserError', async () => {
    const { profiles, profileId, service } = setup(FAILING_FETCH);
    profiles.setLink(profileId, link('lichess'));

    await expect(service.overview(profileId)).rejects.toBeInstanceOf(UserError);
    await expect(service.overview(profileId)).rejects.toThrow(/HTTP 500/u);
  });

  it('caches the overview until it is refreshed or expires', async () => {
    let now = 1_000;
    const { profiles, profileId, listGames, service } = setup(LICHESS_FETCH, {
      now: () => now,
      cacheTtlMs: 1_000
    });
    profiles.setLink(profileId, link('lichess'));

    await service.overview(profileId);
    await service.overview(profileId);
    expect(listGames).toHaveBeenCalledTimes(1);

    await service.overview(profileId, 'lichess', { refresh: true });
    expect(listGames).toHaveBeenCalledTimes(2);

    now += 2_000;
    await service.overview(profileId);
    expect(listGames).toHaveBeenCalledTimes(3);
  });
});
