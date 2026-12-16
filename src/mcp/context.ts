import type { PlatformRoutes } from '../profiles/platforms.js';
import type { ProfileRoutes } from '../profiles/store.js';
import type { ReviewRoutes } from '../review/service.js';
import type { GameStore } from '../store.js';

/** Collaborators shared by every game-server tool registrar. */
export interface McpContext {
  readonly store: Readonly<GameStore>;
  readonly review: ReviewRoutes | null;
  readonly profiles: Readonly<ProfileRoutes> | null;
  readonly platforms: Readonly<PlatformRoutes> | null;
}
