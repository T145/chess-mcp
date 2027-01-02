/**
 * Personalized training plan: combines the Player overview (which already
 * resolves the linked platform account and its recent games) with the local
 * account's completed game reviews and puzzle stats, then hands the numbers to
 * the pure planner in plan.ts. Reviews are only read when complete — nothing
 * here starts an engine search.
 */
import { UserError } from '../errors.js';
import type { PlayerOverviewRoutes } from '../profiles/overview.js';
import type { ProfileRoutes } from '../profiles/store.js';
import { PLATFORM_LABELS } from '../shared/platforms.js';
import type { ChessPlatform, Color, PublicGame, ReviewState } from '../shared/protocol.js';
import type { PuzzleRating, PuzzleStats } from '../shared/puzzles.js';
import type { TrainingPlan } from '../shared/training.js';
import {
  buildTrainingPlan,
  summarizeReviews,
  type PuzzleInsights,
  type ReviewSample
} from './plan.js';

/** The slice of ReviewService the plan reads (easy to fake in tests). */
export interface TrainingReviewSource {
  state(gameId: string): ReviewState;
}

/** The slice of GameStore the plan reads (easy to fake in tests). */
export interface TrainingStoreSource {
  gamesForProfile(profileId: string): readonly PublicGame[];
}

/** The slice of PuzzleService the plan reads; both lookups are optional. */
export interface TrainingPuzzleSource {
  rating?(profileId: string): PuzzleRating | null;
  stats?(profileId: string): PuzzleStats | null;
}

export interface TrainingPlanOptions {
  readonly overview: Readonly<PlayerOverviewRoutes>;
  /** When present, a missing link is reported as a training-plan error up front. */
  readonly profiles?: Readonly<Pick<ProfileRoutes, 'links'>> | null;
  readonly review?: TrainingReviewSource | null;
  readonly puzzles?: TrainingPuzzleSource | null;
  readonly store?: TrainingStoreSource | null;
  readonly now?: () => number;
}

/** The training-plan surface the HTTP API and MCP tools use. */
export interface TrainingPlanRoutes {
  plan(
    profileId: string,
    platform?: ChessPlatform | null,
    options?: Readonly<{ refresh?: boolean }>
  ): Promise<TrainingPlan>;
}

export class TrainingPlanService implements TrainingPlanRoutes {
  private readonly overview: Readonly<PlayerOverviewRoutes>;
  private readonly profiles: Readonly<Pick<ProfileRoutes, 'links'>> | null;
  private readonly review: TrainingReviewSource | null;
  private readonly puzzles: TrainingPuzzleSource | null;
  private readonly store: TrainingStoreSource | null;
  private readonly now: () => number;

  constructor(options: Readonly<TrainingPlanOptions>) {
    this.overview = options.overview;
    this.profiles = options.profiles ?? null;
    this.review = options.review ?? null;
    this.puzzles = options.puzzles ?? null;
    this.store = options.store ?? null;
    this.now = options.now ?? (() => Date.now());
  }

  async plan(
    profileId: string,
    platform: ChessPlatform | null = null,
    options: Readonly<{ refresh?: boolean }> = {}
  ): Promise<TrainingPlan> {
    this.requireLink(profileId, platform);
    const overview = await this.overview.overview(profileId, platform, options);
    const reviews = summarizeReviews(this.reviewedSamples(profileId));
    const puzzles = this.puzzleInsights(profileId);
    return buildTrainingPlan({ overview, reviews, puzzles, now: this.now() });
  }

  private requireLink(profileId: string, platform: ChessPlatform | null): void {
    if (!this.profiles) return;
    const links = this.profiles.links(profileId);
    if (links.length === 0) {
      throw new UserError(
        'Link a Chess.com or Lichess account in your profile to build your training plan.'
      );
    }
    if (platform !== null && !links.some((link) => link.platform === platform)) {
      throw new UserError(
        `No ${PLATFORM_LABELS[platform]} account is linked. Link one in your profile to build your training plan.`
      );
    }
  }

  private reviewedSamples(profileId: string): ReviewSample[] {
    if (!this.review || !this.store) return [];
    const samples: ReviewSample[] = [];
    for (const game of this.store.gamesForProfile(profileId)) {
      if (game.status.phase === 'playing' || game.moves.length === 0) continue;
      const color: Color | null =
        game.seats.white.profileId === profileId
          ? 'white'
          : game.seats.black.profileId === profileId
            ? 'black'
            : null;
      if (color === null) continue;
      const state = this.review.state(game.id);
      if (state.phase !== 'complete' || state.review === null) continue;
      samples.push({ color, review: state.review });
    }
    return samples;
  }

  private puzzleInsights(profileId: string): PuzzleInsights {
    const rating = this.puzzles?.rating?.(profileId) ?? null;
    const stats = this.puzzles?.stats?.(profileId) ?? null;
    return {
      rating: rating?.rating ?? null,
      games: rating?.games ?? 0,
      solved: stats?.solved ?? 0,
      attempted: stats?.attempted ?? 0,
      streak: stats?.streak ?? 0
    };
  }
}
