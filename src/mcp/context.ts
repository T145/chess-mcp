import type { BotInstallStatus } from '../bots/seat.js';
import type { CoachRoutes } from '../coach/service.js';
import type { PlatformRoutes } from '../profiles/platforms.js';
import type { PlayerOverviewRoutes } from '../profiles/overview.js';
import type { ProfileRoutes } from '../profiles/store.js';
import type { WebReaderRoutes } from '../research/reader.js';
import type { ReviewRoutes } from '../review/service.js';
import type { GameStore } from '../store.js';
import type { TablebaseRoutes } from '../tablebase/service.js';
import type { TrainingPlanRoutes } from '../training/service.js';

/** Collaborators shared by every game-server tool registrar. */
export interface McpContext {
  readonly store: Readonly<GameStore>;
  readonly review: ReviewRoutes | null;
  readonly profiles: Readonly<ProfileRoutes> | null;
  readonly platforms: Readonly<PlatformRoutes> | null;
  /** Player overview for linked platform accounts; null when disabled. */
  readonly overview: Readonly<PlayerOverviewRoutes> | null;
  /** Personalized training plan; null when disabled. */
  readonly training: Readonly<TrainingPlanRoutes> | null;
  /** Null when the server runs with --no-bots: no tool may seat a bot. */
  readonly bots: Readonly<BotInstallStatus> | null;
  /** Web research; null when the server was started without a reader. */
  readonly research: Readonly<WebReaderRoutes> | null;
  /** LLM coaching for live games; null disables the coach tools. */
  readonly coach: Readonly<CoachRoutes> | null;
  /** Endgame tablebase probe; null when the server was started without it. */
  readonly tablebase: Readonly<TablebaseRoutes> | null;
}
