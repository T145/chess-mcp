import type { ChessPlatform } from './protocol.js';

/** One result of a recent finished game, from the player's point of view. */
export type OverviewResult = 'W' | 'D' | 'L';

/** One time control's rating and record, as the linked platform reports it. */
export interface OverviewRating {
  /** Time control, e.g. "bullet", "blitz", "rapid", "classical", or "daily". */
  readonly type: string;
  readonly rating: number;
  /** Highest published rating for this time control, when the platform gives one. */
  readonly best: number | null;
  readonly games: number;
  /** Record fields are null when the platform does not publish per-control records. */
  readonly wins: number | null;
  readonly draws: number | null;
  readonly losses: number | null;
}

export interface OverviewTotals {
  readonly games: number;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
}

export interface OverviewColorRecord extends OverviewTotals {
  /** Percentage of these games the player won, 0–100. */
  readonly winPct: number;
}

export interface OverviewOpening {
  readonly name: string;
  readonly count: number;
  /** Percentage of these games the player won, 0–100. */
  readonly winPct: number;
}

export interface OverviewTermination {
  readonly label: string;
  readonly count: number;
}

/** A short read of how the player plays, derived from their recent games. */
export interface PlayerStyle {
  readonly label: string;
  readonly tags: readonly string[];
  readonly description: string;
}

/** Everything the Player overview page shows, assembled on the server. */
export interface PlayerOverview {
  readonly profileId: string;
  readonly platform: ChessPlatform;
  readonly username: string;
  /** Display name published by the platform, when it has one. */
  readonly name: string | null;
  readonly avatarUrl: string | null;
  readonly joinedAt: number | null;
  readonly ratings: readonly OverviewRating[];
  readonly totals: OverviewTotals;
  /** Percentage of the recent games the player won, 0–100. */
  readonly winPct: number;
  /** The newest ten results, newest first. */
  readonly recentForm: readonly OverviewResult[];
  readonly openings: readonly OverviewOpening[];
  readonly style: PlayerStyle;
  readonly resultByColor: Readonly<Record<'white' | 'black', OverviewColorRecord>>;
  readonly averageGameLength: number | null;
  readonly terminations: readonly OverviewTermination[];
  readonly generatedAt: number;
}

export interface OverviewResponse {
  readonly overview: PlayerOverview;
}
