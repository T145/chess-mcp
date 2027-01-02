import { UserError } from '../errors.js';
import type { FetchLike, FetchResponse } from '../shared/fetch.js';
import { httpFetch } from '../shared/http.js';
import type {
  ChessComPuzzleResponse,
  PuzzleAttemptResult,
  PuzzleHint,
  PuzzleOutcome,
  PuzzleProgress,
  PuzzleQuery,
  PuzzleRating,
  PuzzleRatingUpdate,
  PuzzleSource,
  PuzzleStats,
  PuzzleStatus,
  PuzzleView
} from '../shared/puzzles.js';
import {
  CHESSCOM_DAILY_URL,
  CHESSCOM_RANDOM_URL,
  chessComDailyId,
  chessComMeta,
  parseChessComPuzzle,
  type ChessComPuzzleKind
} from './chesscom.js';
import {
  attemptPuzzle,
  hintFor,
  puzzleView,
  type PuzzleAttemptOutcome,
  type StoredPuzzle
} from './core.js';
import { importLichessPuzzles } from './import.js';
import { PuzzleInstaller, type PuzzleInstallerOptions } from './install.js';
import {
  PuzzleProgressStore,
  type PuzzleProgressStoreLike,
  type PuzzleSolver
} from './progress.js';
import type { PuzzleRelease } from './release.js';
import { PuzzleRatingStore, type PuzzleRatingStoreLike } from './ratingStore.js';
import { PuzzleStatsStore, type PuzzleStatsStoreLike } from './stats.js';
import { PuzzleStorage } from './storage.js';

/** Minimal installer surface the service needs (easy to fake in tests). */
interface PuzzleInstallerLike {
  readonly release: PuzzleRelease;
  readonly filePath: string;
  isInstalled(): boolean;
  install(): Promise<void>;
}

/** Minimal storage surface the service needs (easy to fake in tests). */
interface PuzzleStorageLike {
  count(): number;
  next(query?: Readonly<PuzzleQuery>, skipAttemptedBy?: string | null): StoredPuzzle | null;
  get(id: string): StoredPuzzle | null;
  insertMany(puzzles: readonly StoredPuzzle[]): void;
  clearSource(source: string): void;
  close(): void;
}

interface PuzzleServiceOptions {
  readonly dataDir: string;
  /** False when automatic downloads are disabled. */
  readonly enabled?: boolean;
  readonly fetchImpl?: FetchLike;
  /** Clock for choosing today's stored daily puzzle; defaults to Date.now. */
  readonly now?: () => number;
  readonly installer?: PuzzleInstallerLike;
  readonly storage?: PuzzleStorageLike;
  /**
   * Signed-in accounts get a puzzle rating. Pass a store to inject one (tests),
   * null to disable rating entirely, or omit to use SQLite under `dataDir`.
   */
  readonly rating?: PuzzleRatingStoreLike | null;
  /**
   * Verified solution progress, which keeps a client from skipping ahead to the
   * last move. Pass a store to inject one (tests), null to disable the check, or
   * omit to use SQLite under `dataDir`.
   */
  readonly progress?: PuzzleProgressStoreLike | null;
  /**
   * Signed-in accounts keep their training counters (solved/attempted/streak)
   * here. Pass a store to inject one (tests), null to disable them, or omit to
   * use SQLite under `dataDir`.
   */
  readonly stats?: PuzzleStatsStoreLike | null;
  readonly log?: (message: string) => void;
}

/**
 * Owns the local puzzle index: downloads the Lichess export on first boot,
 * streams a sample into SQLite, and serves safe puzzle views plus server-side
 * solution checking. The solution never leaves the server.
 */
export class PuzzleService {
  private readonly installer: PuzzleInstallerLike;
  private readonly storage: PuzzleStorageLike;
  private readonly ratingStore: PuzzleRatingStoreLike | null;
  private readonly progressStore: PuzzleProgressStoreLike | null;
  private readonly statsStore: PuzzleStatsStoreLike | null;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly enabled: boolean;
  private readonly log: (message: string) => void;
  private readonly source: PuzzleSource;
  private status: PuzzleStatus;
  private progress: PuzzleProgress | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(options: Readonly<PuzzleServiceOptions>) {
    this.enabled = options.enabled ?? true;
    this.log = options.log ?? (() => {});
    this.fetchImpl = options.fetchImpl ?? httpFetch;
    this.now = options.now ?? (() => Date.now());

    const installerOptions: PuzzleInstallerOptions = {
      dataDir: options.dataDir,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      log: this.log,
      onProgress: (progress) => {
        this.progress = {
          receivedBytes: progress.receivedBytes,
          totalBytes: progress.totalBytes,
          percent: progress.percent,
          rows: this.progress?.rows ?? 0
        };
        if (this.status.phase === 'downloading') {
          this.status = { ...this.status, progress: this.progress };
        }
      }
    };
    this.installer = options.installer ?? new PuzzleInstaller(installerOptions);
    this.storage = options.storage ?? new PuzzleStorage(options.dataDir);
    this.ratingStore =
      options.rating === undefined ? new PuzzleRatingStore(options.dataDir) : options.rating;
    this.progressStore =
      options.progress === undefined ? new PuzzleProgressStore(options.dataDir) : options.progress;
    this.statsStore =
      options.stats === undefined ? new PuzzleStatsStore(options.dataDir) : options.stats;

    const release = this.installer.release;
    this.source = {
      name: release.name,
      license: release.license,
      licenseUrl: release.licenseUrl,
      sourceUrl: release.sourceUrl
    };

    const count = this.storage.count();
    this.status = {
      phase: count > 0 ? 'ready' : this.enabled ? 'idle' : 'disabled',
      count,
      source: this.source,
      error: null,
      progress: null
    };
  }

  statusInfo(): PuzzleStatus {
    return {
      ...this.status,
      source: this.status.source ? { ...this.status.source } : null,
      progress: this.status.progress ? { ...this.status.progress } : null
    };
  }

  count(): number {
    return this.storage.count();
  }

  /** Download/import the puzzles when needed. Safe to call repeatedly. */
  ensure(): Promise<void> {
    if (this.status.phase === 'ready' || this.status.phase === 'disabled') {
      return Promise.resolve();
    }
    if (this.inFlight) return this.inFlight;

    this.inFlight = this.load().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** Retry after a failure (used by the API's install endpoint). */
  retry(): void {
    if (!this.enabled || this.inFlight) return;
    this.storage.clearSource('lichess');
    this.progress = null;
    this.status = {
      phase: 'idle',
      count: this.storage.count(),
      source: this.source,
      error: null,
      progress: null
    };
    void this.ensure();
  }

  /**
   * A random puzzle matching the filters, or null before the index is ready.
   * `skipAttemptedBy` hides puzzles the account already rated so a solve always
   * counts; it is ignored when every matching puzzle was rated.
   */
  next(
    query: Readonly<PuzzleQuery> = {},
    skipAttemptedBy: string | null = null
  ): PuzzleView | null {
    if (this.status.phase !== 'ready') return null;
    const puzzle = this.storage.next(query, skipAttemptedBy);
    return puzzle ? puzzleView(puzzle) : null;
  }

  /**
   * Chess.com's daily puzzle, stored locally so the attempt endpoint can check
   * it. Today's stored copy answers without a network call unless `refresh` is
   * set; a puzzle from another day is fetched and upserted.
   */
  daily(options: Readonly<{ refresh?: boolean }> = {}): Promise<ChessComPuzzleResponse> {
    if (!options.refresh) {
      const stored = this.storage.get(chessComDailyId(this.now()));
      if (stored)
        return Promise.resolve({ puzzle: puzzleView(stored), meta: chessComMeta(stored) });
    }
    return this.fetchChessCom(CHESSCOM_DAILY_URL, 'daily');
  }

  /** A random past Chess.com puzzle, fetched and stored on every call. */
  random(): Promise<ChessComPuzzleResponse> {
    return this.fetchChessCom(CHESSCOM_RANDOM_URL, 'random');
  }

  private async fetchChessCom(
    url: string,
    kind: ChessComPuzzleKind
  ): Promise<ChessComPuzzleResponse> {
    let response: FetchResponse;
    try {
      response = await this.fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new UserError(`Could not reach Chess.com for the ${kind} puzzle: ${message}`);
    }
    if (!response.ok) {
      throw new UserError(`Chess.com answered HTTP ${response.status} for the ${kind} puzzle.`);
    }
    let payload: unknown;
    try {
      payload = JSON.parse(await response.text());
    } catch {
      throw new UserError(`Chess.com returned an unreadable ${kind} puzzle.`);
    }
    const { stored } = parseChessComPuzzle(payload, kind);
    // The row has to exist before the client can attempt it by id.
    this.storage.insertMany([stored]);
    return { puzzle: puzzleView(stored), meta: chessComMeta(stored) };
  }

  /**
   * The signed-in account's puzzle rating, or null when rating is disabled.
   * Accounts with no rated attempts get the provisional start rating.
   */
  rating(profileId: string): PuzzleRating | null {
    return this.ratingStore?.rating(profileId) ?? null;
  }

  /** The account's counters, or null before its first attempt or when stats are off. */
  stats(profileId: string): PuzzleStats | null {
    return this.statsStore?.stats(profileId) ?? null;
  }

  /** Seed counters into an account that has none yet; stored counters win. */
  adoptStats(profileId: string, stats: Readonly<PuzzleStats>): PuzzleStats | null {
    return this.statsStore?.adopt(profileId, stats) ?? null;
  }

  /** Zero the account's counters. */
  resetStats(profileId: string): PuzzleStats | null {
    return this.statsStore?.reset(profileId) ?? null;
  }

  /**
   * Validate a solver move against the stored solution. Steps must be played in
   * order: the frontier the server has seen for this solver and puzzle is the
   * only position the move can be checked from, so a client cannot read (or be
   * scored on) a later position it never legitimately reached.
   *
   * When `profileId` is set the attempt is rated once per puzzle: a clean solve
   * scores 1, a miss scores the verified fraction of solution moves completed
   * before the wrong move, and a solve after a miss no longer moves the rating.
   * Anonymous callers (no `profileId`) are never rated, but `clientKey` still
   * scopes their progress so they cannot skip ahead either.
   */
  attempt(
    id: string,
    move: string,
    step: number,
    profileId?: string | null,
    clientKey?: string | null
  ): PuzzleAttemptResult {
    const puzzle = this.storage.get(id);
    if (!puzzle) throw new UserError(`Puzzle not found: ${id}.`);
    let result: PuzzleAttemptOutcome;
    try {
      result = attemptPuzzle(puzzle, move, step);
    } catch (error) {
      if (error instanceof RangeError) throw new UserError(error.message);
      throw error;
    }

    const solver: PuzzleSolver = { profileId: profileId ?? null, clientKey: clientKey ?? '' };
    if (this.progressStore) {
      const frontier = this.progressStore.step(solver, puzzle.id);
      if (step > frontier) {
        throw new UserError(
          `Play the solution in order: this puzzle only accepts step ${frontier}.`
        );
      }
      // A failed frontier write surfaces instead of lagging silently: the move
      // checker itself is idempotent, so replaying the same correct move after a
      // transient failure advances again. (Rating failures are swallowed below;
      // they are a side effect, whereas the frontier is state the next move needs.)
      if (result.correct) this.progressStore.advance(solver, puzzle.id, result.step);
    }

    const hinted = this.hintsUsed(solver, puzzle.id) > 0;
    if (!solver.profileId) return { ...result, rating: null, stats: null, hinted };
    return {
      ...result,
      rating: this.applyRating(solver.profileId, puzzle, result, hinted),
      stats: this.applyStats(solver.profileId, {
        step,
        correct: result.correct,
        solved: result.solved
      }),
      hinted
    };
  }

  /**
   * A progressive hint for the solver move at `step`. Like an attempt, the step
   * must be within the verified frontier, and asking for a hint is recorded for
   * the solver so the rating penalty cannot be dodged by refreshing the page.
   */
  hint(id: string, step: number, profileId?: string | null, clientKey?: string | null): PuzzleHint {
    const puzzle = this.storage.get(id);
    if (!puzzle) throw new UserError(`Puzzle not found: ${id}.`);
    const solver: PuzzleSolver = { profileId: profileId ?? null, clientKey: clientKey ?? '' };
    if (this.progressStore) {
      const frontier = this.progressStore.step(solver, puzzle.id);
      if (step > frontier) {
        throw new UserError(
          `Play the solution in order: this puzzle only accepts step ${frontier}.`
        );
      }
    }

    const used = this.hintsUsed(solver, puzzle.id);
    let hint: PuzzleHint;
    try {
      hint = hintFor(puzzle, step, used + 1);
    } catch (error) {
      if (error instanceof RangeError) throw new UserError(error.message);
      throw error;
    }
    this.progressStore?.recordHint(solver, puzzle.id);
    return hint;
  }

  /** Hints recorded for this solver on the puzzle; 0 when tracking is off. */
  private hintsUsed(solver: Readonly<PuzzleSolver>, puzzleId: string): number {
    return this.progressStore?.hints(solver, puzzleId) ?? 0;
  }

  dispose(): void {
    if (this.inFlight) {
      // Do not close the database while an import is still writing to it.
      void this.inFlight.finally(() => {
        this.closeStores();
      });
      return;
    }
    this.closeStores();
  }

  private closeStores(): void {
    this.storage.close();
    this.ratingStore?.close();
    this.progressStore?.close();
    this.statsStore?.close();
  }

  /**
   * Score the settled outcome of a puzzle. A puzzle is rated at most once per
   * account; the ledger in the rating store enforces that, so retries, repeat
   * solves, and solves after a miss return null here. A miss scores the verified
   * fraction of solver moves completed (the frontier the move checker enforced),
   * and the clamp for failed attempts lives in `updateRating`. A hint halves the
   * score, so a hinted solve never gains rating. Rating failures are logged and
   * swallowed: a rating hiccup must never break move checking.
   */
  private applyRating(
    profileId: string,
    puzzle: Readonly<StoredPuzzle>,
    result: PuzzleAttemptOutcome,
    hinted: boolean
  ): PuzzleRatingUpdate | null {
    if (!this.ratingStore) return null;
    // A rating-0 row is an unrated source puzzle (Chess.com), so it never
    // moves the account's rating.
    if (puzzle.rating <= 0) return null;
    const penalty = hinted ? 0.5 : 1;
    let score: number | null = null;
    if (result.correct) {
      score = result.solved ? penalty : null;
    } else {
      // `step` counts the solver moves accepted before the wrong move.
      const total = solverMoveCount(puzzle.moves);
      score = total > 0 ? (result.step / total) * penalty : 0;
    }
    if (score === null) return null;
    try {
      return this.ratingStore.record(profileId, {
        puzzleId: puzzle.id,
        puzzleRating: puzzle.rating,
        score,
        hinted
      });
    } catch (error) {
      this.log(
        `Puzzles: rating update for ${profileId} failed: ${error instanceof Error ? error.message : String(error)}`
      );
      return null;
    }
  }

  /**
   * Fold the move into the account's counters. Failures are logged and
   * swallowed, exactly like a rating hiccup: counters must never break move
   * checking. Anonymous callers keep their counters in the browser.
   */
  private applyStats(profileId: string, outcome: Readonly<PuzzleOutcome>): PuzzleStats | null {
    if (!this.statsStore) return null;
    try {
      return this.statsStore.record(profileId, outcome);
    } catch (error) {
      this.log(
        `Puzzles: stats update for ${profileId} failed: ${error instanceof Error ? error.message : String(error)}`
      );
      return null;
    }
  }

  private async load(): Promise<void> {
    this.status = { ...this.status, phase: 'downloading', error: null, progress: this.progress };

    try {
      if (!this.installer.isInstalled()) {
        await this.installer.install();
      }

      this.status = { ...this.status, phase: 'importing', progress: this.progress };
      this.storage.clearSource('lichess');
      const count = await importLichessPuzzles({
        file: this.installer.filePath,
        storage: this.storage,
        log: this.log,
        onProgress: (progress) => {
          this.progress = {
            receivedBytes: this.progress?.receivedBytes ?? 0,
            totalBytes: this.progress?.totalBytes ?? 0,
            percent: this.progress?.percent ?? null,
            rows: progress.rows
          };
          this.status = { ...this.status, progress: this.progress };
        }
      });

      this.progress = null;
      this.status = { phase: 'ready', count, source: this.source, error: null, progress: null };
      this.log(`Puzzles: ${count} puzzles ready`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.status = {
        phase: 'failed',
        count: this.storage.count(),
        source: this.source,
        error: message,
        progress: null
      };
      this.log(`Puzzles setup failed: ${message}`);
    }
  }
}

const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp; puzzles)';

/** Solver moves in a stored solution: every other entry, starting with the solver. */
function solverMoveCount(moves: string): number {
  const count = moves.split(' ').filter((entry) => entry.length > 0).length;
  return Math.ceil(count / 2);
}
