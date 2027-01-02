import type { ChessPlatform } from './protocol.js';

export type TrainingPriority = 'high' | 'medium' | 'low';

export interface TrainingActivity {
  readonly title: string;
  readonly description: string;
  /** In-app route for the exercise, e.g. "/puzzles". */
  readonly href?: string;
}

export interface TrainingFocus {
  readonly id: string;
  readonly title: string;
  /** Why this area was chosen, in one or two sentences. */
  readonly reason: string;
  readonly priority: TrainingPriority;
  readonly activities: readonly TrainingActivity[];
}

export interface TrainingDay {
  /** Weekday name, Monday through Sunday. */
  readonly day: string;
  /** Focus area title, or "Review"/"Rest" for the light days. */
  readonly focus: string;
  readonly activity: string;
  readonly minutes: number;
  readonly href?: string;
}

export interface TrainingMilestone {
  readonly id: string;
  readonly title: string;
  readonly target: string;
}

/** A personalized training plan derived from a linked platform account and local play. */
export interface TrainingPlan {
  readonly profileId: string;
  readonly platform: ChessPlatform;
  readonly username: string;
  readonly generatedAt: number;
  /** One-sentence overview naming the player and the plan's focus areas. */
  readonly summary: string;
  readonly focusAreas: readonly TrainingFocus[];
  readonly weeklyPlan: readonly TrainingDay[];
  readonly milestones: readonly TrainingMilestone[];
}

export interface TrainingPlanResponse {
  readonly plan: TrainingPlan;
}
