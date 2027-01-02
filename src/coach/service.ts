import { UserError } from '../errors.js';
import type { GameView } from '../game.js';
import { generateGameId } from '../ids.js';
import {
  cleanCoachMessage,
  resolveCoachProfile,
  type AttachCoachRequest,
  type CoachConfig,
  type CoachMessage,
  type CoachState
} from '../shared/coach.js';
import { Emitter } from '../shared/emitter.js';
import type { GameStore } from '../store.js';
import { CoachStorage } from './storage.js';

export interface CoachServiceOptions {
  readonly store: Readonly<GameStore>;
  /** Directory for the coach SQLite tables; omit or pass null for memory only. */
  readonly dataDir?: string | null;
  readonly now?: () => number;
}

/** Emitted whenever a coach is attached, detached, or a message is posted. */
export interface CoachServiceEvent {
  readonly gameId: string;
  /** The coach state after the change, or null when it was detached. */
  readonly coach: CoachState | null;
}

/** What the coach agent gets back from a long-poll for the next thing to answer. */
export interface CoachEventResult {
  readonly coach: CoachState;
  readonly game: GameView;
  readonly timedOut: boolean;
  /** Player chat messages that arrived after the baseline. */
  readonly newMessages: readonly CoachMessage[];
}

export interface WaitForCoachEventOptions {
  /** Ply baseline; omit to wait for moves after the current position. */
  readonly sincePly?: number;
  /** Last message id the coach has seen; omit to wait for new messages only. */
  readonly sinceMessageId?: string;
  readonly timeoutSeconds: number;
}

interface CoachEntry {
  readonly config: CoachConfig;
  readonly messages: readonly CoachMessage[];
}

/** The coach surface the REST routes, WebSocket, and MCP tools use. */
export type CoachRoutes = Pick<
  CoachService,
  'state' | 'attach' | 'detach' | 'playerMessage' | 'coachMessage' | 'waitForEvent' | 'subscribe'
>;

function snapshot(gameId: string, entry: Readonly<CoachEntry>): CoachState {
  return {
    gameId,
    config: { ...entry.config },
    messages: entry.messages.map((message) => ({ ...message }))
  };
}

/**
 * Attached coaches and their chat transcripts. The player writes in the game's
 * chat bar; an LLM coach (over MCP) reads the brief and the player's messages
 * with waitForEvent and replies with coachMessage. Persisted in SQLite when a
 * data directory is given, memory-only otherwise.
 */
export class CoachService {
  private readonly store: Readonly<GameStore>;
  private readonly storage: CoachStorage | null;
  private readonly now: () => number;
  private readonly entries = new Map<string, CoachEntry>();
  private readonly messageIds = new Set<string>();
  private readonly events = new Emitter<CoachServiceEvent>('CoachService');
  private readonly unsubscribeStore: () => void;

  constructor(options: Readonly<CoachServiceOptions>) {
    this.store = options.store;
    this.now = options.now ?? (() => Date.now());
    this.storage = options.dataDir ? new CoachStorage(options.dataDir) : null;
    this.restore();
    this.unsubscribeStore = options.store.subscribe((event) => {
      if (event.type !== 'deleted') return;
      const key = event.id.trim().toLowerCase();
      this.entries.delete(key);
      this.storage?.deleteCoach(key);
    });
  }

  /** The coach attached to a game, or null when there is none. */
  state(gameId: string): CoachState | null {
    const key = this.requireGame(gameId);
    const entry = this.entries.get(key);
    return entry ? snapshot(key, entry) : null;
  }

  /**
   * Attach or replace a game's coach from a preset or custom personality. The
   * original attach time is kept when updating an existing coach; the
   * transcript survives the change.
   */
  attach(gameId: string, request: Readonly<AttachCoachRequest>): CoachState {
    const key = this.requireGame(gameId);
    const profile = resolveCoachProfile(request);
    const existing = this.entries.get(key);
    const config: CoachConfig = {
      ...profile,
      attachedAt: existing?.config.attachedAt ?? this.now()
    };
    const entry: CoachEntry = { config, messages: existing?.messages ?? [] };
    this.entries.set(key, entry);
    this.storage?.saveCoach(key, config, this.now());
    const state = snapshot(key, entry);
    this.events.emit({ gameId: key, coach: state });
    return state;
  }

  /** Remove the coach and its transcript from a game. */
  detach(gameId: string): void {
    const key = this.requireGame(gameId);
    const existed = this.entries.delete(key);
    this.storage?.deleteCoach(key);
    if (existed) this.events.emit({ gameId: key, coach: null });
  }

  /** A player's chat message, tagged with the position it was written at. */
  playerMessage(gameId: string, text: string): CoachState {
    const game = this.store.get(gameId);
    return this.pushMessage(game.id, 'player', text, game.moveCount);
  }

  /** A coach's reply, optionally tied to a ply in the game. */
  coachMessage(gameId: string, text: string, ply?: number | null): CoachState {
    const game = this.store.get(gameId);
    let messagePly: number | null = null;
    if (ply !== undefined && ply !== null) {
      if (!Number.isInteger(ply) || ply < 0 || ply > game.moveCount) {
        throw new UserError(
          `Ply must be an integer between 0 and ${game.moveCount} (the plies played so far).`
        );
      }
      messagePly = ply;
    }
    return this.pushMessage(game.id, 'coach', text, messagePly);
  }

  /**
   * Block until a player chat message or a new move arrives, the game ends, or
   * the timeout elapses. Omitting `sinceMessageId` waits for messages posted
   * after the wait begins (an unknown id replays the whole transcript). Omitting
   * `sincePly` waits for moves after the current position; a game that was
   * already over is not treated as an event, so post-game chat can still be
   * awaited.
   */
  waitForEvent(
    gameId: string,
    options: Readonly<WaitForCoachEventOptions>
  ): Promise<CoachEventResult> {
    let initial: GameView;
    try {
      initial = this.store.get(gameId);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const key = initial.id;
    const initialEntry = this.entries.get(key);
    if (!initialEntry) {
      return Promise.reject(
        new UserError(`No coach is attached to game ${key}. Attach one with coach_game first.`)
      );
    }

    const baselinePly = options.sincePly ?? initial.moveCount;
    const baselineCount =
      options.sinceMessageId === undefined
        ? initialEntry.messages.length
        : (() => {
            const markerIndex = initialEntry.messages.findIndex(
              (message) => message.id === options.sinceMessageId
            );
            return markerIndex === -1 ? 0 : markerIndex + 1;
          })();

    const playerMessagesSince = (entry: Readonly<CoachEntry>): readonly CoachMessage[] =>
      entry.messages.slice(baselineCount).filter((message) => message.role === 'player');

    // Only a game that ends during the wait is new activity; a game that was
    // already over leaves the wait open for chat messages.
    const startedPlaying = initial.isPlaying;
    const moved = (game: Readonly<GameView>): boolean =>
      game.moveCount > baselinePly || (startedPlaying && !game.isPlaying);

    const result = (
      timedOut: boolean,
      game: Readonly<GameView>,
      entry: Readonly<CoachEntry>
    ): CoachEventResult => ({
      coach: snapshot(key, entry),
      game,
      timedOut,
      newMessages: playerMessagesSince(entry)
    });

    if (moved(initial) || playerMessagesSince(initialEntry).length > 0) {
      return Promise.resolve(result(false, initial, initialEntry));
    }

    return new Promise<CoachEventResult>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const cleanups: Array<() => void> = [];

      const cleanup = (): void => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        for (const dispose of cleanups) dispose();
      };

      const finish = (value: Readonly<CoachEventResult>): void => {
        if (settled) return;
        cleanup();
        resolve(value);
      };

      const fail = (error: Readonly<Error>): void => {
        if (settled) return;
        cleanup();
        reject(error);
      };

      const check = (): void => {
        if (settled) return;
        try {
          const game = this.store.get(key);
          const entry = this.entries.get(key);
          if (!entry) {
            fail(new UserError(`The coach was removed from game ${key}.`));
            return;
          }
          if (moved(game) || playerMessagesSince(entry).length > 0) {
            finish(result(false, game, entry));
          }
        } catch (error) {
          fail(error instanceof Error ? error : new Error(String(error)));
        }
      };

      timer = setTimeout(
        () => {
          try {
            const game = this.store.get(key);
            const entry = this.entries.get(key);
            if (entry) finish(result(true, game, entry));
            else fail(new UserError(`The coach was removed from game ${key}.`));
          } catch (error) {
            fail(error instanceof Error ? error : new Error(String(error)));
          }
        },
        Math.max(0, options.timeoutSeconds) * 1_000
      );

      cleanups.push(
        this.store.subscribe((event) => {
          if (event.type === 'deleted' && event.id === key) {
            fail(new UserError(`Game ${key} was deleted while waiting.`));
            return;
          }
          if (event.type === 'game' && event.game.id === key) check();
        }),
        this.events.subscribe((event) => {
          if (event.gameId !== key) return;
          if (event.coach === null) {
            fail(new UserError(`The coach was removed from game ${key}.`));
            return;
          }
          check();
        })
      );
      // Subscribe first, then re-check: an event that landed between the initial
      // check and subscribing still resolves the wait.
      check();
    });
  }

  /** Subscribe to coach changes; returns the unsubscribe function. */
  subscribe(listener: (event: Readonly<CoachServiceEvent>) => void): () => void {
    return this.events.subscribe(listener);
  }

  dispose(): void {
    this.unsubscribeStore();
    this.storage?.close();
  }

  private requireGame(gameId: string): string {
    return this.store.get(gameId).id;
  }

  private pushMessage(
    gameId: string,
    role: CoachMessage['role'],
    text: string,
    ply: number | null
  ): CoachState {
    const entry = this.entries.get(gameId);
    if (!entry) {
      throw new UserError(
        `No coach is attached to game ${gameId}. Attach one with coach_game first.`
      );
    }
    const message: CoachMessage = {
      id: this.newMessageId(),
      role,
      text: cleanCoachMessage(text),
      ply,
      createdAt: this.now()
    };
    const next: CoachEntry = { config: entry.config, messages: [...entry.messages, message] };
    this.entries.set(gameId, next);
    this.storage?.insertMessage({ gameId, ...message });
    const state = snapshot(gameId, next);
    this.events.emit({ gameId, coach: state });
    return state;
  }

  private newMessageId(): string {
    const id = generateGameId((candidate) => this.messageIds.has(candidate));
    this.messageIds.add(id);
    return id;
  }

  private restore(): void {
    if (!this.storage) return;
    for (const stored of this.storage.loadCoaches()) {
      this.entries.set(stored.gameId, { config: stored.config, messages: [] });
    }
    for (const message of this.storage.loadMessages()) {
      this.messageIds.add(message.id);
      const entry = this.entries.get(message.gameId);
      if (!entry) continue;
      const chat: CoachMessage = {
        id: message.id,
        role: message.role,
        text: message.text,
        ply: message.ply,
        createdAt: message.createdAt
      };
      this.entries.set(message.gameId, {
        config: entry.config,
        messages: [...entry.messages, chat]
      });
    }
  }
}
