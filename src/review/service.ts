import { Chess } from 'chess.js';

import type { EngineSession } from '../engine/uci.js';
import { UserError } from '../errors.js';
import type { GameStorage } from '../storage.js';
import type { GameStore, StoreEvent } from '../store.js';
import type { PositionEval } from '../shared/analysis.js';
import { REVIEW_CLASSIFIER_VERSION, buildReview, type HumanRead } from '../shared/classify.js';
import type { OpeningBook, LoadedBook } from '../shared/openings.js';
import type {
  Color,
  EngineStatus,
  MoveRecord,
  ReviewState,
  ReviewSummary
} from '../shared/protocol.js';
import { annotateWithBook } from './annotate.js';
import type { MaiaReader } from './maiaRead.js';

/** The subset of EngineManager the review queue needs (easy to fake in tests). */
export interface ReviewEngine {
  status(): EngineStatus;
  subscribe(listener: (status: Readonly<EngineStatus>) => void): () => void;
  retry(): void;
  waitForEngine(): Promise<EngineSession>;
}

interface ReviewServiceOptions {
  readonly store: Pick<GameStore, 'get' | 'subscribe'>;
  readonly engine: ReviewEngine;
  readonly storage: Pick<GameStorage, 'loadReview' | 'saveReview'> | null;
  readonly depth?: number;
  /** Opening book source; reviews skip book labels when it is unavailable. */
  readonly openings?: ReviewBookSource | null;
  /**
   * Human-model reads at the game's ratings (Maia). Optional: without it the
   * labels fall back to the engine's own numbers.
   */
  readonly maia?: MaiaReader | null;
  /** Start a review when a game finishes in this process. */
  readonly autoAnalyze?: boolean;
  readonly log?: (message: string) => void;
}

/** The subset of OpeningService the review queue needs. */
export interface ReviewBookSource {
  waitForBook(): Promise<OpeningBook | null>;
  loadedBook(): LoadedBook | null;
}

type ReviewListener = (gameId: string, state: Readonly<ReviewState>) => void;

function completeState(review: Readonly<ReviewSummary>): ReviewState {
  return {
    gameId: review.gameId,
    phase: 'complete',
    done: review.moveCount + 1,
    total: review.moveCount + 1,
    review,
    error: null
  };
}

function positionFens(initialFen: string, moves: readonly MoveRecord[]): string[] {
  const chess = new Chess(initialFen);
  const fens = [chess.fen()];
  for (const move of moves) {
    chess.move(move.san);
    fens.push(chess.fen());
  }
  return fens;
}

/**
 * Queues one review at a time, caches completed reviews, persists them, and
 * broadcasts progress. Engine installation is awaited automatically.
 */
export class ReviewService {
  private readonly store: Pick<GameStore, 'get' | 'subscribe'>;
  private readonly engine: ReviewEngine;
  private readonly storage: Pick<GameStorage, 'loadReview' | 'saveReview'> | null;
  private readonly openings: ReviewBookSource | null;
  private readonly maia: MaiaReader | null;
  private readonly depth: number;
  private readonly log: (message: string) => void;
  private readonly states = new Map<string, ReviewState>();
  private readonly listeners = new Set<ReviewListener>();
  private readonly queue: string[] = [];
  private readonly queued = new Set<string>();
  private readonly cancelled = new Set<string>();
  private readonly unsubscribeStore: () => void;
  private running = false;

  constructor(options: ReviewServiceOptions) {
    this.store = options.store;
    this.engine = options.engine;
    this.storage = options.storage;
    this.openings = options.openings ?? null;
    this.maia = options.maia ?? null;
    this.depth = options.depth ?? 14;
    this.log = options.log ?? (() => {});
    this.unsubscribeStore =
      options.autoAnalyze === false
        ? () => {}
        : this.store.subscribe((event) => {
            this.onStoreEvent(event);
          });
  }

  subscribe(listener: ReviewListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeEngine(listener: (status: Readonly<EngineStatus>) => void): () => void {
    return this.engine.subscribe(listener);
  }

  engineStatus(): EngineStatus {
    return this.engine.status();
  }

  retryEngineInstall(): void {
    this.engine.retry();
  }

  /** Current state, loading a saved review lazily. */
  state(gameId: string): ReviewState {
    const game = this.store.get(gameId);
    const current = this.states.get(gameId);
    if (current) return current;

    const stored = this.storedReview(gameId, game.moveCount);
    if (stored) {
      const state = completeState(this.withBookLabels(stored, game.toSnapshot()));
      this.states.set(gameId, state);
      return state;
    }

    return {
      gameId,
      phase: 'idle',
      done: 0,
      total: game.moveCount + 1,
      review: null,
      error: null
    };
  }

  /** Start (or reuse) a review. Only finished games can be reviewed. */
  start(gameId: string): ReviewState {
    const game = this.store.get(gameId);
    if (game.isPlaying) {
      throw new UserError('The game is still running. Reviews are available after it ends.');
    }
    if (game.moveCount === 0) {
      throw new UserError('The game has no moves to review.');
    }

    const existing = this.states.get(gameId);
    if (existing?.phase === 'running' || existing?.phase === 'queued') return existing;
    if (existing?.phase === 'complete' && existing.review?.moveCount === game.moveCount) {
      return existing;
    }

    const stored = this.storedReview(gameId, game.moveCount);
    if (stored) {
      const state = completeState(this.withBookLabels(stored, game.toSnapshot()));
      this.states.set(gameId, state);
      this.emit(state);
      return state;
    }

    this.cancelled.delete(gameId);
    const queued: ReviewState = {
      gameId,
      phase: 'queued',
      done: 0,
      total: game.moveCount + 1,
      review: null,
      error: null
    };
    this.states.set(gameId, queued);
    this.emit(queued);

    if (!this.queued.has(gameId)) {
      this.queued.add(gameId);
      this.queue.push(gameId);
      this.pump();
    }
    return queued;
  }

  /** Resolve when a review finishes, fails, or the timeout expires. */
  waitForCompletion(gameId: string, timeoutMs: number): Promise<ReviewState> {
    const current = this.states.get(gameId);
    if (!current) return Promise.reject(new UserError(`No review is queued for ${gameId}.`));
    if (current.phase === 'complete' || current.phase === 'failed') {
      return Promise.resolve(current);
    }

    return new Promise<ReviewState>((resolve) => {
      let settled = false;
      const finish = (state: Readonly<ReviewState>): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        resolve(state);
      };
      const unsubscribe = this.subscribe((id, state) => {
        if (id === gameId && (state.phase === 'complete' || state.phase === 'failed')) {
          finish(state);
        }
      });
      const timer = setTimeout(() => {
        finish(this.states.get(gameId) ?? current);
      }, timeoutMs);
    });
  }

  dispose(): void {
    this.unsubscribeStore();
    this.listeners.clear();
    this.queue.length = 0;
    this.queued.clear();
  }

  private storedReview(gameId: string, moveCount: number): ReviewSummary | null {
    const review = this.storage?.loadReview(gameId) ?? null;
    if (!review || review.gameId !== gameId || review.moveCount !== moveCount) return null;
    // Labels produced by an older heuristic are stale, and the move qualities
    // cannot be recomputed from the stored engine data: re-run the review.
    if (review.classifier !== REVIEW_CLASSIFIER_VERSION) return null;
    return review;
  }

  /**
   * A cached review may predate opening detection, or be older than the current
   * dataset. Re-label it from its stored engine data; no Stockfish run is needed.
   */
  private withBookLabels(
    review: Readonly<ReviewSummary>,
    game: Readonly<{ initialFen: string; moves: readonly MoveRecord[] }>
  ): ReviewSummary {
    const loaded = this.openings?.loadedBook() ?? null;
    if (!loaded || review.book === loaded.key || review.moveCount !== game.moves.length) {
      return review;
    }

    const annotated = annotateWithBook({
      review,
      initialFen: game.initialFen,
      moves: game.moves,
      book: loaded.book,
      bookKey: loaded.key
    });

    this.storage?.saveReview(annotated);
    this.log(`Refreshed opening labels for ${review.gameId}.`);
    return annotated;
  }

  private onStoreEvent(event: Readonly<StoreEvent>): void {
    if (event.type === 'deleted') {
      this.cancelled.add(event.id);
      this.states.delete(event.id);
      this.queued.delete(event.id);
      return;
    }

    const game = event.game;
    if (game.status.phase === 'playing' || game.moves.length === 0) return;
    if (this.states.has(game.id) || this.cancelled.has(game.id)) return;

    const stored = this.storedReview(game.id, game.moves.length);
    if (stored) {
      const state = completeState(this.withBookLabels(stored, game));
      this.states.set(game.id, state);
      this.emit(state);
      return;
    }

    try {
      this.start(game.id);
    } catch (error) {
      this.log(
        `Could not start review for ${game.id}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  private pump(): void {
    if (this.running) return;

    let gameId = this.queue.shift();
    while (gameId && this.cancelled.has(gameId)) gameId = this.queue.shift();
    if (!gameId) return;

    this.running = true;
    this.queued.delete(gameId);
    void this.analyze(gameId)
      .catch((error: unknown) => {
        this.fail(gameId, error);
      })
      .finally(() => {
        this.running = false;
        this.pump();
      });
  }

  private async analyze(gameId: string): Promise<void> {
    if (this.cancelled.has(gameId)) return;

    const game = this.store.get(gameId);
    const snapshot = game.toSnapshot();
    const fens = positionFens(snapshot.initialFen, snapshot.moves);
    const current = this.states.get(gameId);
    if (!current) return;

    this.set({
      ...current,
      phase: 'running',
      done: 0,
      total: fens.length,
      error: null
    });

    const startedAt = Date.now();
    const session = await this.engine.waitForEngine();
    const book = await this.loadBook();
    const analyses: PositionEval[] = [];

    for (const [index, fen] of fens.entries()) {
      if (this.cancelled.has(gameId)) return;
      // oxlint-disable-next-line no-await-in-loop -- engine searches are serialized
      analyses.push(await session.analyze(fen, { depth: this.depth, multipv: 2 }));
      const state = this.states.get(gameId);
      if (!state) return;
      this.set({ ...state, phase: 'running', done: index + 1, total: fens.length });
    }

    if (this.cancelled.has(gameId)) return;

    const human = await this.humanReads(snapshot.seats, fens, snapshot.moves);

    const review = buildReview({
      gameId,
      initialFen: snapshot.initialFen,
      moves: snapshot.moves,
      fens,
      analyses,
      finalStatus: game.currentStatus,
      engineName: session.engineName,
      depth: this.depth,
      durationMs: Date.now() - startedAt,
      book: book?.book ?? null,
      bookKey: book?.key ?? null,
      human
    });

    this.storage?.saveReview(review);
    this.set(completeState(review));
    this.log(`Review ready for ${gameId} (${review.moveCount} moves).`);
  }

  /**
   * Maia's read of every move at the ratings the game records, or null when the
   * model is not available or the game has no ratings to condition on. A failed
   * read must never cost the review its engine work, so it is swallowed.
   */
  private async humanReads(
    seats: Readonly<Record<Color, { readonly rating?: number }>>,
    fens: readonly string[],
    moves: readonly MoveRecord[]
  ): Promise<readonly (HumanRead | null)[] | null> {
    if (!this.maia) return null;
    try {
      return await this.maia.read({
        fens,
        moves,
        ratings: { white: seats.white.rating ?? null, black: seats.black.rating ?? null }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.log(`Maia read failed; labels fall back to the engine: ${message}`);
      return null;
    }
  }

  /** The book is optional: a failed download must never block a review. */
  private async loadBook(): Promise<LoadedBook | null> {
    if (!this.openings) return null;
    try {
      await this.openings.waitForBook();
      return this.openings.loadedBook();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.log(`Opening book unavailable for this review: ${message}`);
      return null;
    }
  }

  private fail(gameId: string, error: unknown): void {
    if (this.cancelled.has(gameId)) {
      this.states.delete(gameId);
      return;
    }

    const message = error instanceof Error ? error.message : String(error);
    const current = this.states.get(gameId);
    if (!current) return;

    this.set({ ...current, phase: 'failed', error: message, review: null });
    this.log(`Review failed for ${gameId}: ${message}`);
  }

  private set(state: Readonly<ReviewState>): void {
    this.states.set(state.gameId, state);
    this.emit(state);
  }

  private emit(state: Readonly<ReviewState>): void {
    for (const listener of this.listeners) {
      try {
        listener(state.gameId, state);
      } catch (error) {
        this.log(
          `Review listener failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  }
}

export type ReviewRoutes = Pick<
  ReviewService,
  | 'start'
  | 'waitForCompletion'
  | 'state'
  | 'engineStatus'
  | 'retryEngineInstall'
  | 'subscribe'
  | 'subscribeEngine'
>;
