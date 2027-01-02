import type { AnalysisLibraryRoutes } from '../analysis/library.js';
import type { PositionEngine } from '../courses/analysis.js';
import type { CoachRoutes } from '../coach/service.js';
import type { ProgressRoutes } from '../courses/progress.js';
import type { CourseRoutes } from '../courses/store.js';
import type { BotInstallStatus } from '../bots/seat.js';
import type { BoardRoutes } from '../boards/service.js';
import type { ExplorerRoutes } from '../explorer/service.js';
import type { TablebaseRoutes } from '../tablebase/service.js';
import type { PlatformRoutes } from '../profiles/platforms.js';
import type { PlayerOverviewRoutes } from '../profiles/overview.js';
import type { ProfileRoutes } from '../profiles/store.js';
import type { WebReaderRoutes } from '../research/reader.js';
import type { ReviewRoutes } from '../review/service.js';
import type { TrainingPlanRoutes } from '../training/service.js';
import type { OpeningLine } from '../shared/openings.js';
import type { EngineStatus, OpeningStatus } from '../shared/protocol.js';
import type {
  ChessComPuzzleResponse,
  DailyPuzzleCalendarDay,
  PuzzleAttemptResult,
  PuzzleHint,
  PuzzleHistoryEntry,
  PuzzleQuery,
  PuzzleRating,
  PuzzleStats,
  PuzzleStatus,
  PuzzleView
} from '../shared/puzzles.js';
import type { PieceThemeRoutes } from '../pieceThemes/service.js';
import type { GameStore } from '../store.js';

export type { CoachRoutes } from '../coach/service.js';

/** The slice of the bot installer the HTTP API needs (easy to fake in tests). */
export type BotsRoutes = BotInstallStatus;

/** The subset of OpeningService the HTTP API needs (easy to fake in tests). */
export interface OpeningsRoutes {
  statusInfo(): OpeningStatus;
  bookText(): string | null;
  etag(): string | null;
  retry(): void;
  /** Named opening lines for course authoring; optional for older fakes. */
  catalogText?(): string | null;
  catalogEtag?(): string | null;
  catalog?(): OpeningLine[] | null;
}

/** The subset of PuzzleService the HTTP API needs (easy to fake in tests). */
export interface PuzzleRoutes {
  statusInfo(): PuzzleStatus;
  retry(): void;
  /**
   * A random puzzle for the caller. `skipAttemptedBy` is the signed-in account,
   * so puzzles it already rated are served last (the service relaxes the filter
   * when the pool is exhausted).
   */
  next(query?: Readonly<PuzzleQuery>, skipAttemptedBy?: string | null): PuzzleView | null;
  /**
   * Chess.com's daily puzzle for a date (default today), stored locally so
   * attempts can be checked. Optional for older fakes; the route answers 503
   * when it is absent.
   */
  daily?(options?: Readonly<{ refresh?: boolean; date?: string }>): Promise<ChessComPuzzleResponse>;
  /**
   * Stored Chess.com daily puzzles with the signed-in account's completion
   * marks. Optional for older fakes; the route answers `{ days: [] }`.
   */
  dailyCalendar?(profileId?: string | null): readonly DailyPuzzleCalendarDay[];
  /** A random past Chess.com puzzle, fetched and stored on every call. */
  random?(): Promise<ChessComPuzzleResponse>;
  /**
   * `profileId` rates the attempt for a signed-in account; omit for anonymous
   * play. `clientKey` scopes anonymous solution progress so a signed-out solver
   * cannot skip ahead either.
   */
  attempt(
    id: string,
    move: string,
    step: number,
    profileId?: string | null,
    clientKey?: string | null
  ): PuzzleAttemptResult;
  /**
   * A progressive hint for the solver move at `step`, recorded for the caller
   * so the rating penalty applies. Optional for older fakes; the route answers
   * 503 when it is absent.
   */
  hint?(id: string, step: number, profileId?: string | null, clientKey?: string | null): PuzzleHint;
  /**
   * The account's puzzle rating. Optional so older fakes keep working; routes
   * answer `{ rating: null }` when it is absent or the rating is disabled.
   */
  rating?(profileId: string): PuzzleRating | null;
  /**
   * The account's training counters, or null when none are stored yet. Optional
   * for the same reason as `rating`: routes answer `{ stats: null }`.
   */
  stats?(profileId: string): PuzzleStats | null;
  /** Seed counters for an account that has none yet; stored counters win. */
  adoptStats?(profileId: string, stats: Readonly<PuzzleStats>): PuzzleStats | null;
  /** Zero the account's training counters. */
  resetStats?(profileId: string): PuzzleStats | null;
  /**
   * The account's recent settled attempts, newest first. Optional for older
   * fakes; the route answers `{ history: [] }` when it is absent.
   */
  history?(profileId: string, limit?: number): readonly PuzzleHistoryEntry[] | null;
  /** Clear the account's attempt history; the route answers 503 when absent. */
  clearHistory?(profileId: string): void;
}

/** Optional collaborators the app wires in; each is disabled when absent. */
export interface AppOptions {
  readonly review?: ReviewRoutes | null;
  readonly pieceThemes?: PieceThemeRoutes | null;
  /** Board textures and drop backdrops; boards still render without them. */
  readonly boards?: BoardRoutes | null;
  readonly openings?: OpeningsRoutes | null;
  /** Puzzle training is enabled when the service is wired in. */
  readonly puzzles?: PuzzleRoutes | null;
  readonly courses?: CourseRoutes | null;
  readonly courseProgress?: ProgressRoutes | null;
  readonly profiles?: ProfileRoutes | null;
  /** Chess.com / Lichess linking; defaults to the public platforms service. */
  readonly platforms?: PlatformRoutes | null;
  /** Player overview; defaults to the public overview service, null disables it. */
  readonly overview?: PlayerOverviewRoutes | null;
  /** Personalized training plan; defaults to the planner over the other services, null disables it. */
  readonly training?: TrainingPlanRoutes | null;
  /** Engine used by the course endpoint's read-only analyze_position tool. */
  readonly engine?: PositionEngine | null;
  /** Answers whether a bot preset's engine is installed on this machine. */
  readonly bots?: BotsRoutes | null;
  /** Web research behind the read_url tool; disabled when absent. */
  readonly research?: WebReaderRoutes | null;
  /** LLM coaching for live games; defaults to an in-memory coach service. */
  readonly coach?: CoachRoutes | null;
  /** Game explorer statistics; defaults to the Lichess masters explorer. */
  readonly explorer?: ExplorerRoutes | null;
  /** Endgame tablebase probe; defaults to the Lichess Syzygy tablebase. */
  readonly tablebase?: TablebaseRoutes | null;
  /** Saved analysis library; defaults to an in-memory library. */
  readonly analyses?: AnalysisLibraryRoutes | null;
}

/**
 * Resolved collaborators passed to each route module. Every optional service
 * from {@link AppOptions} is normalized to `null` so routes branch on one
 * stable set of values.
 */
export interface ServerContext {
  readonly store: Readonly<GameStore>;
  /** Accounts are always enabled. */
  readonly profiles: ProfileRoutes;
  /** External account linking and game import. */
  readonly platforms: PlatformRoutes;
  /** Player overview for linked platform accounts; null when disabled. */
  readonly overview: PlayerOverviewRoutes | null;
  /** Personalized training plan; null when disabled. */
  readonly training: TrainingPlanRoutes | null;
  readonly review: ReviewRoutes | null;
  readonly pieceThemes: PieceThemeRoutes | null;
  readonly boards: BoardRoutes | null;
  readonly openings: OpeningsRoutes | null;
  /** Puzzle training; null when the server was started without it. */
  readonly puzzles: PuzzleRoutes | null;
  /** Course authoring and playback are always enabled. */
  readonly courses: CourseRoutes;
  readonly courseProgress: ProgressRoutes;
  readonly engine: PositionEngine | null;
  readonly bots: BotsRoutes | null;
  /** Coach chat and the agent loop are always enabled. */
  readonly coach: CoachRoutes;
  readonly explorer: ExplorerRoutes;
  readonly tablebase: TablebaseRoutes;
  readonly analyses: AnalysisLibraryRoutes;
}

/** Engine status used when engine review is not configured. */
export function unavailableEngineStatus(): EngineStatus {
  return {
    phase: 'unavailable',
    name: null,
    version: null,
    path: null,
    managed: false,
    depth: 14,
    download: null,
    error: 'Engine review is not enabled on this server.'
  };
}

/** Opening status used when the opening book is not configured. */
export function unavailableOpeningsStatus(): OpeningStatus {
  return {
    phase: 'disabled',
    positions: 0,
    source: null,
    error: 'The opening book is not enabled on this server.'
  };
}

/** Puzzle status used when puzzle training is not configured. */
export function unavailablePuzzlesStatus(): PuzzleStatus {
  return {
    phase: 'disabled',
    count: 0,
    source: null,
    error: 'Puzzle training is not enabled on this server.',
    progress: null
  };
}
