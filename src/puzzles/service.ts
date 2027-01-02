import { UserError } from '../errors.js';
import type { FetchLike, FetchResponse } from '../shared/fetch.js';
import { httpFetch } from '../shared/http.js';
import type {
  ChessComPuzzleResponse,
  DailyPuzzleCalendarDay,
  PuzzleAttemptResult,
  PuzzleHint,
  PuzzleHistoryEntry,
  PuzzleHistoryInput,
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
  isUtcDate,
  parseChessComPuzzle,
  utcDate,
  type ChessComPuzzleKind
} from './chesscom.js';
import {
  attemptPuzzle,
  hintFor,
  puzzleView,
  solverMoveCount,
  type PuzzleAttemptOutcome,
  type StoredPuzzle
} from './core.js';
import { importLichessPuzzles } from './import.js';
import { PuzzleDailyDoneStore, type PuzzleDailyDoneStoreLike } from './dailyDone.js';
import { PuzzleHistoryStore, type PuzzleHistoryStoreLike } from './history.js';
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
  count(source?: string): number;
  next(query?: Readonly<PuzzleQuery>, skipAttemptedBy?: string | null): StoredPuzzle | null;
  get(id: string): StoredPuzzle | null;
  insertMany(puzzles: readonly StoredPuzzle[]): void;
  listChessComDates(): Array<{ date: string; title: string | null }>;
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
  /**
   * Settled attempts per account. Pass a store to inject one (tests), null to
   * disable history, or omit to use SQLite under `dataDir`.
   */
  readonly history?: PuzzleHistoryStoreLike | null;
  /**
   * Completed Chess.com daily puzzles per account, backing the daily calendar's
   * check marks. Pass a store to inject one (tests), null to disable them, or
   * omit to use SQLite under `dataDir`.
   */
  readonly dailyDone?: PuzzleDailyDoneStoreLike | null;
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
  private readonly historyStore: PuzzleHistoryStoreLike | null;
  private readonly dailyDoneStore: PuzzleDailyDoneStoreLike | null;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly enabled: boolean;
  private readonly log: (message: string) => void;
  /** Step of the last logged miss per account and puzzle, to avoid duplicate rows. */
  private readonly missLogged = new Map<string, number>();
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
    this.historyStore =
      options.history === undefined
        ? new PuzzleHistoryStore({ dataDir: options.dataDir })
        : options.history;
    this.dailyDoneStore =
      options.dailyDone === undefined
        ? new PuzzleDailyDoneStore({ dataDir: options.dataDir })
        : options.dailyDone;

    const release = this.installer.release;
    this.source = {
      name: release.name,
      license: release.license,
      licenseUrl: release.licenseUrl,
      sourceUrl: release.sourceUrl
    };

    const count = this.storage.count();
    // A cached Chess.com puzzle must not make the Lichess index look ready:
    // next() serves only the Lichess sample, and setup still has to run.
    const lichessCount = this.storage.count('lichess');
    this.status = {
      phase: lichessCount > 0 ? 'ready' : this.enabled ? 'idle' : 'disabled',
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
   * set; a past date must already be stored, because Chess.com's public API
   * only publishes today's daily puzzle and a random past one.
   */
  async daily(
    options: Readonly<{ refresh?: boolean; date?: string }> = {}
  ): Promise<ChessComPuzzleResponse> {
    const today = utcDate(this.now());
    const date = options.date?.trim() ?? today;
    if (!isUtcDate(date)) {
      throw new UserError(`"${date}" is not a calendar date. Use YYYY-MM-DD.`);
    }
    if (date > today) {
      throw new UserError(`The daily puzzle for ${date} has not been published yet.`);
    }
    if (date !== today) {
      const storedPast = this.storage.get(chessComDailyId(Date.parse(`${date}T00:00:00Z`)));
      if (storedPast) {
        return { puzzle: puzzleView(storedPast), meta: chessComMeta(storedPast) };
      }
      throw new UserError(
        `No daily puzzle is stored for ${date}. Chess.com publishes today's puzzle and a random ` +
          'past puzzle; a past daily joins the archive once this server has fetched it.'
      );
    }
    if (!options.refresh) {
      const stored = this.storage.get(chessComDailyId(this.now()));
      if (stored) return { puzzle: puzzleView(stored), meta: chessComMeta(stored) };
    }
    const fetched = await this.fetchChessCom(CHESSCOM_DAILY_URL, 'daily');
    return fetched;
  }

  /** Stored Chess.com daily puzzles, with this account's completion marks. */
  dailyCalendar(profileId?: string | null): DailyPuzzleCalendarDay[] {
    const completed = new Set(
      profileId && this.dailyDoneStore ? this.dailyDoneStore.days(profileId) : []
    );
    return this.storage.listChessComDates().map(({ date, title }) => ({
      date,
      title,
      completed: completed.has(date)
    }));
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

  /** The account's settled attempts, newest first; null when history is off. */
  history(profileId: string, limit?: number): PuzzleHistoryEntry[] | null {
    return this.historyStore?.list(profileId, limit) ?? null;
  }

  /** Delete every stored attempt for the account. */
  clearHistory(profileId: string): void {
    this.historyStore?.clear(profileId);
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

    const solvers = this.solversFor(profileId, clientKey);
    const primary = solvers[0] ?? { profileId: null, clientKey: '' };
    if (this.progressStore) {
      const frontier = this.progressStore.step(primary, puzzle.id);
      if (step > frontier) {
        throw new UserError(
          `Play the solution in order: this puzzle only accepts step ${frontier}.`
        );
      }
      // A failed frontier write surfaces instead of lagging silently: the move
      // checker itself is idempotent, so replaying the same correct move after a
      // transient failure advances again. (Rating failures are swallowed below;
      // they are a side effect, whereas the frontier is state the next move needs.)
      if (result.correct) this.progressStore.advance(primary, puzzle.id, result.step);
    }

    const hintsUsed = this.hintsUsed(solvers, puzzle.id);
    const hinted = hintsUsed > 0;
    if (primary.profileId && result.correct) {
      this.missLogged.delete(missKey(primary.profileId, puzzle.id));
    }
    let response: PuzzleAttemptResult;
    if (primary.profileId) {
      const rating = this.applyRating(primary.profileId, puzzle, result, hinted);
      const stats = this.applyStats(primary.profileId, {
        step,
        correct: result.correct,
        solved: result.solved
      });
      this.applyHistory(
        primary.profileId,
        puzzle,
        result,
        hinted,
        hintsUsed,
        rating?.delta ?? null
      );
      if (result.correct && result.solved) this.markDailyDone(primary.profileId, puzzle);
      response = { ...result, rating, stats, hinted };
    } else {
      response = { ...result, rating: null, stats: null, hinted };
    }
    // A settled attempt starts a fresh hint budget on the next try; an
    // anonymous miss can be retried, so its hints (and penalty) stay recorded.
    const settled = result.correct ? result.solved : primary.profileId !== null;
    if (settled) this.resetHints(solvers, puzzle.id);
    return response;
  }

  /**
   * A progressive hint for the solver move at `step`. Like an attempt, the step
   * must be within the verified frontier, and asking for a hint is recorded for
   * the solver so the rating penalty cannot be dodged by refreshing the page.
   */
  hint(id: string, step: number, profileId?: string | null, clientKey?: string | null): PuzzleHint {
    const puzzle = this.storage.get(id);
    if (!puzzle) throw new UserError(`Puzzle not found: ${id}.`);
    const solvers = this.solversFor(profileId, clientKey);
    const primary = solvers[0] ?? { profileId: null, clientKey: '' };
    if (this.progressStore) {
      const frontier = this.progressStore.step(primary, puzzle.id);
      if (step > frontier) {
        throw new UserError(
          `Play the solution in order: this puzzle only accepts step ${frontier}.`
        );
      }
    }

    // The level counts hints asked on this step; the total count (driven by the
    // max across a signed-in account and this client's anonymous record) drives
    // the rating penalty, so hinting signed out and solving signed in still costs.
    const used = this.stepHintsUsed(solvers, puzzle.id);
    let hint: PuzzleHint;
    try {
      hint = hintFor(puzzle, step, used + 1);
    } catch (error) {
      if (error instanceof RangeError) throw new UserError(error.message);
      throw error;
    }
    for (const solver of solvers) this.progressStore?.recordHint(solver, puzzle.id);
    return hint;
  }

  /** The solver identities whose hint records apply to this caller. */
  private solversFor(profileId?: string | null, clientKey?: string | null): PuzzleSolver[] {
    const solvers: PuzzleSolver[] = [];
    if (profileId) solvers.push({ profileId, clientKey: '' });
    if (clientKey) solvers.push({ profileId: null, clientKey });
    if (solvers.length === 0) solvers.push({ profileId: null, clientKey: '' });
    return solvers;
  }

  /** Highest hint total across the caller's identities; 0 when tracking is off. */
  private hintsUsed(solvers: readonly PuzzleSolver[], puzzleId: string): number {
    if (!this.progressStore) return 0;
    let most = 0;
    for (const solver of solvers) {
      most = Math.max(most, this.progressStore.hints(solver, puzzleId));
    }
    return most;
  }

  /** Highest per-step hint count across the caller's identities. */
  private stepHintsUsed(solvers: readonly PuzzleSolver[], puzzleId: string): number {
    if (!this.progressStore) return 0;
    let most = 0;
    for (const solver of solvers) {
      most = Math.max(most, this.progressStore.stepHints(solver, puzzleId));
    }
    return most;
  }

  private resetHints(solvers: readonly PuzzleSolver[], puzzleId: string): void {
    for (const solver of solvers) this.progressStore?.resetHints(solver, puzzleId);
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
    this.historyStore?.close();
    this.dailyDoneStore?.close();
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
    const score = this.attemptScore(puzzle, result, hinted);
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
   * The rating score of an attempt that settles, or null while the solution is
   * still in progress. A clean solve scores 1, a miss scores the verified
   * fraction of solver moves completed, and a hint halves either.
   */
  private attemptScore(
    puzzle: Readonly<StoredPuzzle>,
    result: PuzzleAttemptOutcome,
    hinted: boolean
  ): number | null {
    const penalty = hinted ? 0.5 : 1;
    if (result.correct) return result.solved ? penalty : null;
    // `result.step` counts the solver moves accepted before the wrong move.
    const total = solverMoveCount(puzzle.moves);
    return total > 0 ? (result.step / total) * penalty : 0;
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

  /**
   * Record a settled attempt (a miss or a solve, never an intermediate correct
   * move) in the account's history. Like the rating and counters, a history
   * write failure is logged and swallowed so move checking keeps working.
   */
  private applyHistory(
    profileId: string,
    puzzle: Readonly<StoredPuzzle>,
    result: PuzzleAttemptOutcome,
    hinted: boolean,
    hints: number,
    ratingDelta: number | null
  ): void {
    if (!this.historyStore) return;
    if (result.correct && !result.solved) return;
    const solved = result.correct && result.solved;
    if (!solved) {
      // Repeated wrong moves at the same step are one settled miss, not a row each.
      const key = missKey(profileId, puzzle.id);
      if (this.missLogged.get(key) === result.step) return;
      this.missLogged.set(key, result.step);
    }
    const score = this.attemptScore(puzzle, result, hinted) ?? 0;
    const input: PuzzleHistoryInput = {
      puzzleId: puzzle.id,
      puzzleRating: puzzle.rating > 0 ? puzzle.rating : null,
      themes: puzzle.themes.split(' ').filter((tag) => tag.length > 0),
      solved,
      score,
      steps: solved ? solverMoveCount(puzzle.moves) : result.step,
      hints,
      ratingDelta
    };
    try {
      this.historyStore.record(profileId, input);
    } catch (error) {
      this.log(
        `Puzzles: history write for ${profileId} failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /** Record a solved Chess.com daily for the account's calendar check mark. */
  private markDailyDone(profileId: string, puzzle: Readonly<StoredPuzzle>): void {
    if (!this.dailyDoneStore || puzzle.source !== 'chesscom') return;
    if (!puzzle.id.startsWith('chesscom-daily-')) return;
    const day = puzzle.id.slice('chesscom-daily-'.length);
    try {
      this.dailyDoneStore.mark(profileId, day);
    } catch (error) {
      this.log(
        `Puzzles: daily completion for ${profileId} failed: ${error instanceof Error ? error.message : String(error)}`
      );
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

/** Map key for the last logged miss of one account on one puzzle. */
function missKey(profileId: string, puzzleId: string): string {
  return `${profileId}\u0000${puzzleId}`;
}
