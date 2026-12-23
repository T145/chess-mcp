/**
 * The server-side bot driver.
 *
 * It watches the store for games where the side to move is a bot seat and makes
 * that move, either from the opening book (seeded, so two games differ) or from
 * the seat's engine. A UCI engine gets one process per game; an ONNX seat shares
 * the loaded model and keeps only its rating and seed. The review engine is
 * never reused, so bot play cannot weaken analysis.
 */
import { setTimeout as sleep } from 'node:timers/promises';

import type { OpeningBook } from '../shared/openings.js';
import {
  botDisplayName,
  findBotPreset,
  goTokens,
  type BotClockBudget,
  type BotPreset
} from '../shared/bots.js';
import type { BotSeatInfo, Color, GameClock } from '../shared/protocol.js';
import { remainingMs } from '../shared/timeControl.js';
import type { GameStore } from '../store.js';
import { loadBook, pickBookMove } from './book.js';
import { boardHistory } from './history.js';
import { seededRandom } from './random.js';
import { botMoveTimeoutMs, hostBotSearch, openBotSession, type BotSession } from './runtime.js';

interface BotDriverOptions {
  readonly store: Readonly<GameStore>;
  readonly dataDir: string;
  readonly log: (message: string) => void;
  /** Live engine processes kept at once; the least recently used is closed. */
  readonly maxSessions?: number;
  /** Replace the engine factory in tests. */
  readonly createSession?: (
    preset: Readonly<BotPreset>,
    rating: number,
    seed: number,
    clock: Readonly<GameClock> | null
  ) => Promise<BotSession>;
  /** Opening book; loaded from the data directory when omitted. */
  readonly book?: OpeningBook | null;
  /** Seeded pause before a move is applied, so the board does not jump. */
  readonly thinkDelayMs?: (random: () => number) => number;
}

interface SessionEntry {
  readonly session: BotSession;
  lastUsed: number;
}

const DEFAULT_THINK_DELAY = (random: () => number): number => 150 + Math.floor(random() * 450);

/** Cap the cosmetic pause when the move is spending a real clock. */
const CLOCKED_THINK_DELAY_MAX_MS = 100;

/** Clock-aware search budget for the side to move, or null in an untimed game. */
function clockBudget(clock: Readonly<GameClock>, seat: Color): BotClockBudget {
  const now = Date.now();
  return {
    whiteMs: remainingMs(clock, 'white', now),
    blackMs: remainingMs(clock, 'black', now),
    incrementMs: clock.incrementMs,
    turn: seat
  };
}

/**
 * Key a live session or an in-flight move by its seat. A bot-vs-bot game has two
 * engines, so a per-game key would hand the second seat the first one's engine.
 */
function seatKey(gameId: string, seat: Color): string {
  return `${gameId}:${seat}`;
}

export class BotDriver {
  private readonly options: BotDriverOptions;
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly pending = new Set<string>();
  private readonly createSession: NonNullable<BotDriverOptions['createSession']>;
  private readonly book: OpeningBook | null;
  private readonly thinkDelayMs: (random: () => number) => number;
  private unsubscribe: (() => void) | null = null;
  private disposed = false;

  constructor(options: Readonly<BotDriverOptions>) {
    this.options = options;
    this.createSession =
      options.createSession ??
      ((preset, rating, seed, clock) =>
        openBotSession(preset, rating, seed, options.dataDir, null, options.log, clock));
    this.book = options.book === undefined ? loadBook(options.dataDir) : options.book;
    this.thinkDelayMs = options.thinkDelayMs ?? DEFAULT_THINK_DELAY;
  }

  /** Begin watching games. Safe to call once. */
  start(): void {
    if (this.unsubscribe || this.disposed) return;

    this.unsubscribe = this.options.store.subscribe((event) => {
      if (event.type === 'deleted') {
        void this.release(event.id);
        return;
      }
      this.schedule(event.game.id);
    });

    // Restored games may already have a bot on move.
    for (const game of this.options.store.list()) this.schedule(game.id);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;

    const entries = [...this.sessions.values()];
    this.sessions.clear();
    for (const entry of entries) {
      // oxlint-disable-next-line no-await-in-loop -- disposal is cheap and ordered
      await entry.session.dispose();
    }
  }

  private schedule(gameId: string): void {
    if (this.disposed) return;

    let game;
    try {
      game = this.options.store.get(gameId);
    } catch {
      return;
    }

    if (!game.isPlaying) {
      void this.release(gameId);
      return;
    }

    // A bot waits for the opposing seat: an LLM-vs-bot game must not start
    // moving until the agent has taken the open seat.
    if (!game.bothSeatsClaimed) return;

    const seat: Color = game.turn;
    const bot = game.seats[seat].bot;
    if (!bot) return;

    // One move per seat at a time. A bot-vs-bot game has two keys, so the next
    // side can be scheduled by the publish that ends this move.
    const key = seatKey(gameId, seat);
    if (this.pending.has(key)) return;

    this.pending.add(key);
    void this.play(gameId, seat, bot, game.fen, game.moveCount)
      .catch((error: unknown) => {
        this.options.log(`Bot move failed in ${gameId} (${seat}): ${String(error)}`);
      })
      .finally(() => {
        this.pending.delete(key);
      });
  }

  private async play(
    gameId: string,
    seat: Color,
    bot: Readonly<BotSeatInfo>,
    fen: string,
    ply: number
  ): Promise<void> {
    const preset = findBotPreset(bot.presetId);
    if (!preset) {
      this.options.log(`Unknown bot preset "${bot.presetId}" in ${gameId}.`);
      return;
    }

    const random = seededRandom((bot.seed + ply * 0x9e3779b1) >>> 0);
    const bound = this.options.store.get(gameId);
    const clock = bound.currentClock;
    const budget = clock ? clockBudget(clock, seat) : null;
    const theory =
      this.book && ply < preset.bookPlies ? pickBookMove(fen, this.book, random) : null;

    // Book moves never need an engine, which keeps a 79M model unloaded until
    // a bot actually has to think.
    let move = theory;
    if (!move) {
      const session = await this.acquire(gameId, seat, preset, bot.rating, bot.seed, clock);
      move = await session.move(
        fen,
        goTokens(hostBotSearch(preset), budget),
        botMoveTimeoutMs(preset),
        { history: boardHistory(bound.initialFen, bound.sanMoves), ply }
      );
    }
    if (!move) throw new Error(`${preset.id} returned no move for ${fen}.`);

    const delay = this.thinkDelayMs(random);
    // Skip the cosmetic pause entirely when the mover is nearly out of time.
    const remaining = budget ? (seat === 'white' ? budget.whiteMs : budget.blackMs) : Infinity;
    await sleep(
      clock ? (remaining < 1_000 ? 0 : Math.min(delay, CLOCKED_THINK_DELAY_MAX_MS)) : delay
    );

    // The position may have moved on (resignation, flag fall, deletion) while
    // the engine searched; never apply a stale move.
    const after = this.options.store.get(gameId);
    if (!after.isPlaying || after.turn !== seat || after.fen !== fen) return;

    this.options.store.moveAsBot(gameId, seat, move, `${botDisplayName(preset, bot.rating)} (bot)`);
  }

  private async acquire(
    gameId: string,
    seat: Color,
    preset: Readonly<BotPreset>,
    rating: number,
    seed: number,
    clock: Readonly<GameClock> | null
  ): Promise<BotSession> {
    const key = seatKey(gameId, seat);
    const existing = this.sessions.get(key);
    if (existing) {
      existing.lastUsed = Date.now();
      return existing.session;
    }

    const session = await this.createSession(preset, rating, seed, clock);
    this.sessions.set(key, { session, lastUsed: Date.now() });
    await this.evict();
    return session;
  }

  /** Close the least recently used sessions past the cap. */
  private async evict(): Promise<void> {
    // Four seats ≈ two bot-vs-bot games (or two human-vs-bot games) before the
    // least recently used engine is closed.
    const limit = this.options.maxSessions ?? 4;
    while (this.sessions.size > limit) {
      const victim = [...this.sessions.entries()]
        .filter(([key]) => !this.pending.has(key))
        .toSorted((left, right) => left[1].lastUsed - right[1].lastUsed)[0];
      if (!victim) return;

      this.sessions.delete(victim[0]);
      // oxlint-disable-next-line no-await-in-loop -- dispose one victim at a time
      await victim[1].session.dispose();
    }
  }

  /** Close both seats of a game (or the single seat it had). */
  private async release(gameId: string): Promise<void> {
    const prefix = `${gameId}:`;
    const entries = [...this.sessions.entries()].filter(([key]) => key.startsWith(prefix));
    for (const [key, entry] of entries) {
      this.sessions.delete(key);
      // oxlint-disable-next-line no-await-in-loop -- dispose one seat at a time
      await entry.session.dispose();
    }
  }
}
