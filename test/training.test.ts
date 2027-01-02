import { describe, expect, it, vi } from 'vitest';

import { PlayerOverviewService } from '../src/profiles/overview.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { FetchResponse } from '../src/shared/fetch.js';
import type { PlayerOverview } from '../src/shared/overview.js';
import type {
  ChessPlatform,
  Color,
  MoveQuality,
  MoveRecord,
  PublicGame,
  ReviewState,
  ReviewSummary
} from '../src/shared/protocol.js';
import type { PuzzleRating, PuzzleStats } from '../src/shared/puzzles.js';
import {
  buildTrainingPlan,
  buildWeeklyPlan,
  summarizeReviews,
  type PuzzleInsights,
  type ReviewInsights,
  type ReviewSample
} from '../src/training/plan.js';
import { TrainingPlanService } from '../src/training/service.js';

const EMPTY_COUNTS: Readonly<Record<MoveQuality, number>> = {
  book: 0,
  ingenious: 0,
  brilliant: 0,
  great: 0,
  best: 0,
  excellent: 0,
  tricky: 0,
  good: 0,
  inaccuracy: 0,
  mistake: 0,
  miss: 0,
  blunder: 0,
  forced: 0
};

function reviewSample(
  color: Color,
  counts: Partial<Record<MoveQuality, number>>,
  accuracy: number
): ReviewSample {
  const filled: Record<MoveQuality, number> = { ...EMPTY_COUNTS, ...counts };
  const summary: ReviewSummary = {
    version: 1,
    gameId: 'reviewed',
    moveCount: 40,
    engineName: 'Stockfish',
    depth: 14,
    createdAt: 1,
    durationMs: 1,
    accuracy: color === 'white' ? { white: accuracy, black: 0 } : { white: 0, black: accuracy },
    counts:
      color === 'white'
        ? { white: filled, black: { ...EMPTY_COUNTS } }
        : { white: { ...EMPTY_COUNTS }, black: filled },
    evalGraph: [],
    moves: []
  };
  return { color, review: summary };
}

/** A balanced overview that triggers none of the focus rules on its own. */
/** A balanced overview that triggers none of the focus rules on its own. */
function overview(overrides: Readonly<Partial<PlayerOverview>> = {}): PlayerOverview {
  return {
    profileId: 'alice',
    platform: 'chesscom',
    username: 'AliceGM',
    name: 'Alice',
    avatarUrl: null,
    joinedAt: null,
    ratings: [
      {
        type: 'blitz',
        rating: 1500,
        best: null,
        games: 20,
        wins: 8,
        draws: 8,
        losses: 4
      }
    ],
    totals: { games: 10, wins: 4, draws: 4, losses: 2 },
    winPct: 40,
    recentForm: ['W', 'L', 'D', 'W', 'W'],
    openings: [{ name: 'Italian Game', count: 3, winPct: 67 }],
    style: { label: 'Balanced club player', tags: ['balanced'], description: 'Plays.' },
    resultByColor: {
      white: { games: 5, wins: 2, draws: 2, losses: 1, winPct: 40 },
      black: { games: 5, wins: 2, draws: 2, losses: 1, winPct: 40 }
    },
    averageGameLength: 35,
    terminations: [{ label: 'Resignation', count: 10 }],
    generatedAt: 1,
    ...overrides
  };
}

const NO_REVIEWS: ReviewInsights = {
  reviewedGames: 0,
  blunders: 0,
  misses: 0,
  mistakes: 0,
  inaccuracies: 0,
  averageAccuracy: null
};

const NO_PUZZLES: PuzzleInsights = { rating: null, games: 0, solved: 0, attempted: 0, streak: 0 };

function planFrom(
  overrides: Readonly<Partial<PlayerOverview>> = {},
  extra: Readonly<{ reviews?: ReviewInsights; puzzles?: PuzzleInsights }> = {}
) {
  return buildTrainingPlan({
    overview: overview(overrides),
    reviews: extra.reviews ?? NO_REVIEWS,
    puzzles: extra.puzzles ?? NO_PUZZLES,
    now: 1_000
  });
}

describe('review summarising', { tags: ['unit'] }, () => {
  it('sums the player labels and average accuracy across completed reviews', () => {
    const insights = summarizeReviews([
      reviewSample('white', { blunder: 2, miss: 1, mistake: 1, inaccuracy: 2 }, 70),
      reviewSample('black', { blunder: 1, mistake: 2, inaccuracy: 1 }, 60)
    ]);

    expect(insights).toEqual({
      reviewedGames: 2,
      blunders: 3,
      misses: 1,
      mistakes: 3,
      inaccuracies: 3,
      averageAccuracy: 65
    });
    expect(summarizeReviews([]).averageAccuracy).toBeNull();
  });
});

describe('training focus rules', { tags: ['unit'] }, () => {
  it('turns review blunders and misses into a high-priority tactics focus', () => {
    const plan = planFrom(
      {},
      {
        reviews: summarizeReviews([
          reviewSample('white', { blunder: 3, miss: 1 }, 60),
          reviewSample('black', { blunder: 2 }, 55)
        ])
      }
    );

    const tactics = plan.focusAreas[0];
    expect(tactics?.id).toBe('tactics');
    expect(tactics?.priority).toBe('high');
    expect(tactics?.reason).toContain('5 blunders');
    expect(tactics?.reason).toContain('1 miss');
    expect(tactics?.reason).toContain('2 reviewed games');
    expect(tactics?.activities[0]?.href).toBe('/puzzles');
    expect(plan.milestones.map((entry) => entry.id)).toContain('tactics-puzzles');
  });

  it('flags a puzzle rating well below the game rating', () => {
    const plan = planFrom(
      {},
      {
        puzzles: { rating: 1200, games: 20, solved: 10, attempted: 12, streak: 1 }
      }
    );

    const tactics = plan.focusAreas[0];
    expect(tactics?.id).toBe('tactics');
    expect(tactics?.priority).toBe('high');
    expect(tactics?.reason).toContain('puzzle rating (1200)');
    expect(tactics?.reason).toContain('300 points below');
    expect(plan.summary).toContain('1200 puzzle rating');
  });

  it('flags a low puzzle solve rate', () => {
    const plan = planFrom(
      {},
      {
        puzzles: { rating: 1500, games: 20, solved: 2, attempted: 10, streak: 0 }
      }
    );

    const tactics = plan.focusAreas.find((focus) => focus.id === 'tactics');
    expect(tactics?.priority).toBe('medium');
    expect(tactics?.reason).toContain('solved 2 of 10 puzzles (20%)');
  });

  it('leaves tactics alone when the gap and solve rate are healthy', () => {
    const plan = planFrom(
      {},
      {
        puzzles: { rating: 1360, games: 20, solved: 7, attempted: 10, streak: 2 }
      }
    );

    expect(plan.focusAreas.map((focus) => focus.id)).toEqual(['consistency', 'fundamentals']);
  });

  it('flags a narrow and score-light opening repertoire', () => {
    const narrowWeak = planFrom({
      openings: [{ name: 'London System', count: 7, winPct: 30 }]
    });
    const focus = narrowWeak.focusAreas.find((entry) => entry.id === 'openings');

    expect(focus?.priority).toBe('high');
    expect(focus?.reason).toContain('London System');
    expect(focus?.reason).toContain('7 of your 10 recent games');
    expect(focus?.reason).toContain('30%');
    expect(narrowWeak.milestones[0]?.title).toContain('London System');

    const narrowOnly = planFrom({
      openings: [{ name: 'London System', count: 7, winPct: 60 }]
    });
    expect(narrowOnly.focusAreas.find((entry) => entry.id === 'openings')?.priority).toBe('medium');
  });

  it('flags a colour imbalance when one side clearly scores better', () => {
    const plan = planFrom({
      resultByColor: {
        white: { games: 5, wins: 5, draws: 0, losses: 0, winPct: 100 },
        black: { games: 5, wins: 1, draws: 0, losses: 4, winPct: 20 }
      }
    });

    const focus = plan.focusAreas.find((entry) => entry.id === 'colour-balance');
    expect(focus?.priority).toBe('medium');
    expect(focus?.reason).toContain('100% as white');
    expect(focus?.reason).toContain('20% as black');
    expect(focus?.activities[0]?.title).toBe('Practice as black');
  });

  it('flags a large gap between time-control ratings as the lowest priority', () => {
    const plan = planFrom({
      ratings: [
        {
          type: 'blitz',
          rating: 1500,
          best: null,
          games: 10,
          wins: null,
          draws: null,
          losses: null
        },
        {
          type: 'bullet',
          rating: 1200,
          best: null,
          games: 10,
          wins: null,
          draws: null,
          losses: null
        }
      ]
    });

    expect(plan.focusAreas.map((focus) => focus.id)).toEqual(['consistency', 'time-control']);
    const focus = plan.focusAreas[1];
    expect(focus?.priority).toBe('low');
    expect(focus?.reason).toBe(
      'Your blitz rating (1500) is 300 points above your bullet rating (1200).'
    );
  });

  it('flags endgame technique for long, draw-heavy games', () => {
    const plan = planFrom({
      totals: { games: 10, wins: 2, draws: 5, losses: 3 },
      averageGameLength: 60
    });

    const focus = plan.focusAreas.find((entry) => entry.id === 'endgames');
    expect(focus?.priority).toBe('medium');
    expect(focus?.reason).toContain('average 60 moves');
    expect(focus?.reason).toContain('50% end in draws');
  });

  it('falls back to consistency and fundamentals when nothing specific stands out', () => {
    const plan = planFrom({}, { puzzles: NO_PUZZLES });

    expect(plan.focusAreas.map((focus) => focus.id)).toEqual(['consistency', 'fundamentals']);
    expect(plan.focusAreas[0]?.priority).toBe('medium');
    expect(plan.focusAreas[1]?.priority).toBe('low');
    expect(plan.focusAreas[1]?.reason).toContain('No single weakness stands out');
    expect(plan.summary).toContain('Alice, this plan builds your');
    expect(plan.summary).toContain('10 recent games on Chess.com');
  });

  it('keeps the three highest-priority focus areas, high before medium before low', () => {
    const plan = planFrom(
      {
        totals: { games: 10, wins: 2, draws: 5, losses: 3 },
        averageGameLength: 60,
        openings: [{ name: 'London System', count: 7, winPct: 30 }],
        resultByColor: {
          white: { games: 5, wins: 5, draws: 0, losses: 0, winPct: 100 },
          black: { games: 5, wins: 1, draws: 0, losses: 4, winPct: 20 }
        },
        ratings: [
          {
            type: 'blitz',
            rating: 1500,
            best: null,
            games: 10,
            wins: null,
            draws: null,
            losses: null
          },
          {
            type: 'bullet',
            rating: 1200,
            best: null,
            games: 10,
            wins: null,
            draws: null,
            losses: null
          }
        ]
      },
      {
        reviews: summarizeReviews([reviewSample('white', { blunder: 4, miss: 2 }, 50)])
      }
    );

    expect(plan.focusAreas).toHaveLength(3);
    expect(plan.focusAreas.map((focus) => focus.id)).toEqual([
      'tactics',
      'openings',
      'colour-balance'
    ]);
    expect(plan.focusAreas.map((focus) => focus.priority)).toEqual(['high', 'high', 'medium']);
  });
});

describe('weekly plan and milestones', { tags: ['unit'] }, () => {
  it('lays out Monday through Sunday with a review day and a rest day', () => {
    const plan = planFrom(
      {},
      {
        puzzles: { rating: 1100, games: 20, solved: 5, attempted: 10, streak: 1 }
      }
    );
    const days = plan.weeklyPlan;

    expect(days).toHaveLength(7);
    expect(days.map((day) => day.day)).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday'
    ]);
    expect(days[5]).toMatchObject({ day: 'Saturday', focus: 'Review', minutes: 20 });
    expect(days[6]).toMatchObject({ day: 'Sunday', focus: 'Rest', minutes: 10 });
    for (const day of days) {
      expect(day.minutes).toBeGreaterThan(0);
      expect(day.activity.trim().length).toBeGreaterThan(0);
    }
    expect(days[0]?.focus).toBe('Tactics & blunder reduction');
  });

  it('alternates two focus areas across the weekdays', () => {
    const plan = planFrom({});
    const weekdays = plan.weeklyPlan.slice(0, 5);
    expect(weekdays.map((day) => day.focus)).toEqual([
      'Consistency & game review',
      'Chess fundamentals',
      'Consistency & game review',
      'Chess fundamentals',
      'Consistency & game review'
    ]);
  });

  it('gives every focus area at least one unique milestone', () => {
    const plan = planFrom(
      {},
      {
        reviews: summarizeReviews([reviewSample('white', { blunder: 4 }, 50)])
      }
    );
    const ids = plan.milestones.map((milestone) => milestone.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const focus of plan.focusAreas) {
      expect(plan.milestones.length).toBeGreaterThanOrEqual(plan.focusAreas.length);
      expect(focus.activities.length).toBeGreaterThan(0);
    }
    for (const milestone of plan.milestones) {
      expect(milestone.title.trim().length).toBeGreaterThan(10);
      expect(milestone.target.trim().length).toBeGreaterThan(0);
    }
  });

  it('returns an empty schedule when there are no focus areas', () => {
    expect(buildWeeklyPlan([])).toEqual([]);
  });
});

function seat(name: string, profileId: string | null) {
  return {
    kind: 'human' as const,
    name,
    ...(profileId === null ? {} : { profileId })
  };
}

function publicGame(
  id: string,
  phase: PublicGame['status']['phase'],
  whiteProfileId: string | null,
  blackProfileId: string | null,
  moveCount: number
): PublicGame {
  const moves: MoveRecord[] = Array.from({ length: moveCount }, (_, index) => ({
    san: 'e4',
    from: 'e2',
    to: 'e4',
    color: index % 2 === 0 ? 'white' : 'black'
  }));
  return {
    id,
    initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    turn: 'white',
    inCheck: false,
    status: { phase, winner: null, reason: '' },
    seats: { white: seat('White', whiteProfileId), black: seat('Black', blackProfileId) },
    moves,
    lastMove: moves.at(-1) ?? null,
    drawOffer: null,
    legalMoves: [],
    pgn: '',
    clock: null,
    createdAt: 1,
    updatedAt: 1
  };
}

function completeReview(color: Color, blunder: number): ReviewState {
  const counts: Record<MoveQuality, number> = { ...EMPTY_COUNTS, blunder };
  const review: ReviewSummary = {
    version: 1,
    gameId: 'g',
    moveCount: 20,
    engineName: 'Stockfish',
    depth: 14,
    createdAt: 1,
    durationMs: 1,
    accuracy: { white: 60, black: 55 },
    counts:
      color === 'white'
        ? { white: counts, black: { ...EMPTY_COUNTS } }
        : { white: { ...EMPTY_COUNTS }, black: counts },
    evalGraph: [],
    moves: []
  };
  return { gameId: 'g', phase: 'complete', done: 21, total: 21, review, error: null };
}

function linkedAccount() {
  const profiles = new ProfileStore();
  const auth = profiles.signup({ username: 'alice', password: 'correct horse' });
  profiles.setLink(auth.profile.id, {
    platform: 'chesscom',
    username: 'AliceGM',
    rating: 1500,
    ratingType: 'blitz',
    avatarUrl: null,
    linkedAt: 1,
    updatedAt: 1
  });
  return { profiles, profileId: auth.profile.id };
}

describe('training plan service', { tags: ['unit'] }, () => {
  it('rejects an account with no linked platform account', async () => {
    const profiles = new ProfileStore();
    const auth = profiles.signup({ username: 'alice', password: 'correct horse' });
    const fetchImpl = vi.fn<() => Promise<FetchResponse>>();
    const service = new TrainingPlanService({
      overview: new PlayerOverviewService({
        profiles,
        platforms: {
          listGames: () => Promise.resolve({ platform: 'chesscom', username: 'AliceGM', games: [] })
        },
        fetchImpl
      }),
      profiles,
      now: () => 1_000
    });

    await expect(service.plan(auth.profile.id)).rejects.toThrow(
      'Link a Chess.com or Lichess account in your profile to build your training plan.'
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects a platform that is not linked', async () => {
    const { profiles, profileId } = linkedAccount();
    const service = new TrainingPlanService({
      overview: { overview: () => Promise.resolve(overviewOverrides()) },
      profiles
    });

    await expect(service.plan(profileId, 'lichess')).rejects.toThrow(
      /No Lichess account is linked/u
    );
  });

  it('combines the overview, completed reviews, and puzzle stats', async () => {
    const { profiles, profileId } = linkedAccount();
    const games = [
      publicGame('g1', 'resigned', profileId, null, 20),
      publicGame('g2', 'checkmate', null, profileId, 20),
      publicGame('live', 'playing', profileId, null, 5),
      publicGame('empty', 'resigned', profileId, null, 0),
      publicGame('other', 'resigned', null, null, 10)
    ];
    const reviewedGames: string[] = [];
    const ratings = new Map<string, PuzzleRating>([[profileId, { rating: 1300, games: 12 }]]);
    const stats = new Map<string, PuzzleStats>([
      [profileId, { solved: 3, attempted: 6, streak: 0, bestStreak: 2 }]
    ]);
    const overviewCalls: {
      profileId: string;
      platform: ChessPlatform | null | undefined;
      refresh: boolean | undefined;
    }[] = [];
    const service = new TrainingPlanService({
      overview: {
        overview: (id, platform, options) => {
          overviewCalls.push({ profileId: id, platform, refresh: options?.refresh });
          return Promise.resolve(overviewOverrides());
        }
      },
      profiles,
      store: { gamesForProfile: () => games },
      review: {
        state: (gameId) => {
          reviewedGames.push(gameId);
          return gameId === 'g1'
            ? completeReview('white', 2)
            : gameId === 'g2'
              ? completeReview('black', 2)
              : { gameId, phase: 'idle', done: 0, total: 0, review: null, error: null };
        }
      },
      puzzles: {
        rating: (id) => ratings.get(id) ?? null,
        stats: (id) => stats.get(id) ?? null
      },
      now: () => 1_234
    });

    const plan = await service.plan(profileId, null, { refresh: true });

    expect(overviewCalls).toEqual([{ profileId, platform: null, refresh: true }]);
    expect(reviewedGames).toEqual(['g1', 'g2']);
    expect(plan.generatedAt).toBe(1_234);
    expect(plan.focusAreas[0]?.id).toBe('tactics');
    expect(plan.focusAreas[0]?.priority).toBe('medium');
    expect(plan.focusAreas[0]?.reason).toContain('4 blunders');
    expect(plan.focusAreas[0]?.reason).toContain('200 points below');
    expect(plan.summary).toContain('1300 puzzle rating');
  });

  it('still builds a plan when reviews and puzzles are not wired in', async () => {
    const { profiles, profileId } = linkedAccount();
    const service = new TrainingPlanService({
      overview: { overview: () => Promise.resolve(overviewOverrides()) },
      profiles,
      now: () => 5
    });

    const plan = await service.plan(profileId);

    expect(plan.generatedAt).toBe(5);
    expect(plan.focusAreas.map((focus) => focus.id)).toEqual(['consistency', 'fundamentals']);
    expect(plan.weeklyPlan).toHaveLength(7);
  });
});

function overviewOverrides(): PlayerOverview {
  return overview({ profileId: 'alice', platform: 'chesscom', username: 'AliceGM' });
}
