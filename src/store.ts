import { UserError } from './errors.js';
import { Game, type ImportedGameMetadata, type SeatState } from './game.js';
import { generateGameId } from './ids.js';
import { Emitter } from './shared/emitter.js';
import { playableStartFen } from './shared/startPosition.js';
import { cleanDisplayName, samePlayerName } from './shared/text.js';
import { GameStorage, type GameStorageView } from './storage.js';
import { hashToken, newToken } from './tokens.js';
import type {
  ClockConfig,
  Color,
  DrawAction,
  MoveInput,
  PublicGame,
  PublicProfile,
  SeatKind
} from './shared/protocol.js';

interface CreateGameOptions {
  as: Color | 'none';
  name: string;
  kind: SeatKind;
  /** Omit or pass null for an untimed game. */
  timeControl?: ClockConfig | null;
  /** Starting FEN; omit or pass blank for the standard initial position. */
  fen?: string | null;
  /** Attach the seat to a saved profile; its name overrides `name`. */
  profileId?: string | null;
}

/**
 * The slice of ProfileStore GameStore needs. A profile token acts as a seat
 * token in every game where that profile holds a seat.
 */
interface ProfileResolver {
  get(id: string): PublicProfile;
  profileForToken(token: string): PublicProfile | null;
}

interface GameStoreOptions {
  /** Directory for saved games. Omit or pass null to keep games in memory only. */
  dataDir?: string | null;
  /** Set false to disable the background flag-fall ticker (tests drive tick()). */
  autoTick?: boolean;
  /** Enables profile tokens and profile-linked seats. */
  profiles?: ProfileResolver | null;
}

interface CreatedGame {
  game: PublicGame;
  seat: Color | null;
  token: string | null;
}

interface JoinedGame {
  game: PublicGame;
  seat: Color;
  token: string;
}

interface SwappedSeats {
  game: PublicGame;
  /** The seat the caller holds after the swap. */
  seat: Color;
}

/** A finished external game, replayed into the same model as local games. */
interface ImportGameOptions extends ImportedGameMetadata {
  readonly white: string;
  readonly black: string;
  /** SAN moves, oldest first. */
  readonly moves: readonly string[];
  readonly result: '1-0' | '0-1' | '1/2-1/2';
  /** FEN the game started from; the standard start when omitted. */
  readonly initialFen?: string;
  /** When the game was played; the import time when omitted. */
  readonly playedAt?: number;
  /** Attach this profile to the seat holding `profileColor`. */
  readonly profileId?: string | null;
  readonly profileColor?: Color | null;
}

/** Everything the store needs to seat a bot in an open seat. */
interface FillBotSeatOptions {
  readonly presetId: string;
  readonly rating: number;
  /** Per-game seed for the bot's choices. */
  readonly seed: number;
  /** Display name for the seat, e.g. "Maia-3 1600". */
  readonly name: string;
}

export type StoreEvent = { type: 'game'; game: PublicGame } | { type: 'deleted'; id: string };

type Listener = (event: Readonly<StoreEvent>) => void;

const MAX_GAMES = 200;

/** A seat token matches one game; a session token matches the games its account seats. */
const INVALID_SEAT_TOKEN =
  'Invalid seat token for this game. Pass the seat_token returned by create_game or join_game ' +
  'for this game.';

function openSeat(): SeatState {
  return { kind: 'open', name: 'Open' };
}

/** A seat from an imported game, keeping its source rating when one was published. */
function importedSeat(
  name: string,
  profileId: string | null,
  rating: number | null | undefined
): SeatState {
  return {
    kind: 'human',
    name,
    ...(profileId ? { profileId } : {}),
    ...(rating !== undefined && rating !== null && Number.isFinite(rating) && rating > 0
      ? { rating }
      : {})
  };
}

export class GameStore {
  private readonly games = new Map<string, Game>();
  private readonly events = new Emitter<StoreEvent>('GameStore');
  private readonly profiles: ProfileResolver | null;
  readonly storage: GameStorageView | null;
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor(options: Readonly<GameStoreOptions> = {}) {
    this.storage = options.dataDir ? new GameStorage(options.dataDir) : null;
    this.profiles = options.profiles ?? null;
    if (this.storage) this.restore();
    if (options.autoTick !== false) {
      this.ticker = setInterval(() => {
        this.tick();
      }, 1_000);
      // Never keep the process (or a test run) alive just for the clock.
      this.ticker.unref();
    }
  }

  /** Stop the background clock ticker and close the database connection. */
  dispose(): void {
    if (this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
    this.storage?.close();
  }

  /** Flag any game whose side to move has run out of time. */
  tick(now: number = Date.now()): void {
    for (const game of this.games.values()) {
      if (game.settleClock(now)) this.publish(game);
    }
  }

  subscribe(listener: Listener): () => void {
    return this.events.subscribe(listener);
  }

  list(): PublicGame[] {
    const now = Date.now();
    for (const game of this.games.values()) game.settleClock(now);
    return [...this.games.values()]
      .map((game) => this.publicGame(game))
      .toSorted((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): Game {
    const key = id.trim().toLowerCase();
    const game = this.games.get(key);
    if (!game) {
      throw new UserError(`Game not found: ${id}. Use list_games to see the games stored here.`);
    }
    // Lazy flag-fall: a read must never report a move that is already illegal.
    game.settleClock();
    return game;
  }

  getPublic(id: string): PublicGame {
    return this.publicGame(this.get(id));
  }

  /**
   * Public view for the web app and HTTP API. Move notes (an agent's reasoning)
   * stay hidden while the game is in progress, so an opponent cannot read them
   * before the game is over; they appear in the PGN and move list afterwards.
   */
  private publicGame(game: Game): PublicGame {
    return game.toPublic({ revealNotes: !game.isPlaying });
  }

  playerSeat(id: string, token: string): Color {
    const seat = this.seatForToken(this.get(id), token);
    if (!seat) throw new UserError(INVALID_SEAT_TOKEN);
    return seat;
  }

  create(options: Readonly<CreateGameOptions>): CreatedGame {
    // Validate the starting position before anything is created or evicted.
    const fen = options.fen?.trim() ? playableStartFen(options.fen) : null;
    this.evictIfNeeded();

    const id = generateGameId((candidate) => this.games.has(candidate));
    const profile = options.profileId ? this.requireProfile(options.profileId) : null;
    const name = profile ? profile.name : cleanDisplayName(options.name, 'Player');

    if (options.as === 'none') {
      const game = new Game({
        id,
        seats: { white: openSeat(), black: openSeat() },
        ...(fen === null ? {} : { fen }),
        clock: options.timeControl ?? null
      });
      this.games.set(id, game);
      this.publish(game);
      return { game: this.publicGame(game), seat: null, token: null };
    }

    const token = newToken();
    const caller: SeatState = {
      kind: options.kind,
      name,
      tokenHash: hashToken(token),
      ...(profile ? { profileId: profile.id } : {})
    };
    const seats: Record<Color, SeatState> =
      options.as === 'white'
        ? { white: caller, black: openSeat() }
        : { white: openSeat(), black: caller };

    const game = new Game({
      id,
      seats,
      ...(fen === null ? {} : { fen }),
      clock: options.timeControl ?? null
    });
    this.games.set(id, game);
    this.publish(game);
    return { game: this.publicGame(game), seat: options.as, token };
  }

  join(
    id: string,
    seat: Color,
    name: string,
    kind: SeatKind,
    profileId?: string | null
  ): JoinedGame {
    const game = this.get(id);
    const target = game.seats[seat];
    if (target.kind !== 'open') {
      throw new UserError(`The ${seat} seat is already claimed by ${target.name}.`);
    }

    const profile = profileId ? this.requireProfile(profileId) : null;
    if (profile) {
      const other: Color = seat === 'white' ? 'black' : 'white';
      if (game.seats[other].profileId === profile.id) {
        throw new UserError(`This profile already holds the ${other} seat in the game.`);
      }
    }

    const token = newToken();
    game.seats[seat] = {
      kind,
      name: profile ? profile.name : cleanDisplayName(name, 'Player'),
      tokenHash: hashToken(token),
      ...(profile ? { profileId: profile.id } : {})
    };
    game.syncPgnHeaders();
    // Both seats are filled now, so the clock can start.
    game.startClock();
    this.publish(game);
    return { game: this.publicGame(game), seat, token };
  }

  /** Everything the store needs to seat a bot in an open seat. */
  fillBotSeat(id: string, seat: Color, bot: Readonly<FillBotSeatOptions>): PublicGame {
    const game = this.get(id);
    const target = game.seats[seat];
    if (target.kind !== 'open') {
      throw new UserError(`The ${seat} seat is already claimed by ${target.name}.`);
    }

    game.seats[seat] = {
      kind: 'bot',
      name: cleanDisplayName(bot.name, 'Player'),
      bot: { presetId: bot.presetId, rating: bot.rating, seed: bot.seed }
    };
    game.syncPgnHeaders();
    // Both seats are filled now, so the clock can start.
    game.startClock();
    this.publish(game);
    return this.publicGame(game);
  }

  /**
   * A bot seat moves without a token: the seat kind is the credential. This is a
   * store method only — no REST route or MCP tool exposes it — so a client can
   * never move for a bot seat by pretending to be one.
   */
  moveAsBot(id: string, seat: Color, move: Readonly<MoveInput>, note?: string): PublicGame {
    const game = this.get(id);
    if (game.seats[seat].kind !== 'bot') {
      throw new UserError(`The ${seat} seat is not a bot seat.`);
    }
    if (seat !== game.turn) {
      throw new UserError(`It is ${game.turn}'s turn, not ${seat}'s.`);
    }

    game.applyMove(move, Date.now(), note);
    this.publish(game);
    return this.publicGame(game);
  }

  /**
   * Save a finished external game (a Chess.com / Lichess PGN replayed into the
   * local model). Returns null when an identical finished game is already
   * stored, so importing a history repeatedly does not duplicate games.
   */
  importGame(options: Readonly<ImportGameOptions>): PublicGame | null {
    const white = cleanDisplayName(options.white, 'White');
    const black = cleanDisplayName(options.black, 'Black');
    if (options.moves.length === 0) {
      throw new UserError('An imported game needs at least one move.');
    }
    if (this.findEquivalentGame(white, black, options.moves) !== null) return null;

    this.evictIfNeeded();
    const id = generateGameId((candidate) => this.games.has(candidate));
    const playedAt =
      options.playedAt !== undefined && Number.isFinite(options.playedAt)
        ? options.playedAt
        : Date.now();

    const profile = options.profileId ? this.requireProfile(options.profileId) : null;
    const profileId = profile?.id ?? null;
    const profileColor = profileId ? (options.profileColor ?? null) : null;
    const seats: Record<Color, SeatState> = {
      white: importedSeat(white, profileColor === 'white' ? profileId : null, options.whiteRating),
      black: importedSeat(black, profileColor === 'black' ? profileId : null, options.blackRating)
    };

    const game = new Game({
      id,
      seats,
      ...(options.initialFen ? { fen: options.initialFen } : {}),
      now: playedAt
    });
    const moveClocks = options.moveClocks ?? null;
    try {
      options.moves.forEach((san, index) => {
        game.applyMove(san, playedAt, undefined, moveClocks?.[index] ?? undefined);
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new UserError(`Imported game could not be replayed: ${detail}`);
    }
    game.applyResult(options.result);
    const finalClocks = moveClocks?.at(-1) ?? null;
    if (options.clock !== undefined && options.clock !== null && finalClocks !== null) {
      game.attachClock(options.clock, finalClocks);
    }

    this.games.set(id, game);
    this.publish(game);
    return this.publicGame(game);
  }

  /**
   * Merge freshly parsed metadata into a finished imported game and publish
   * it so open views update. Returns null when the game is missing, running,
   * or unchanged.
   */
  refreshImportedGame(id: string, metadata: Readonly<ImportedGameMetadata>): PublicGame | null {
    const game = this.games.get(id.trim().toLowerCase());
    if (!game || game.isPlaying) return null;
    if (!game.mergeImportedMetadata(metadata)) return null;
    this.publish(game);
    return this.publicGame(game);
  }

  /**
   * The local id of a finished game with these players and moves, if one is
   * already saved. Used both to dedupe imports and to mark candidates in the
   * import menu.
   */
  findEquivalentGame(white: string, black: string, moves: readonly string[]): string | null {
    for (const game of this.games.values()) {
      if (game.isPlaying) continue;
      if (
        !samePlayerName(game.seats.white.name, white) ||
        !samePlayerName(game.seats.black.name, black)
      ) {
        continue;
      }
      const sanMoves = game.sanMoves;
      if (sanMoves.length !== moves.length) continue;
      if (sanMoves.every((san, index) => san === moves[index])) return game.id;
    }
    return null;
  }

  /** Games in which a profile currently holds a seat, newest activity first. */
  gamesForProfile(profileId: string): PublicGame[] {
    const now = Date.now();
    const games: PublicGame[] = [];
    for (const game of this.games.values()) {
      if (game.seats.white.profileId !== profileId && game.seats.black.profileId !== profileId) {
        continue;
      }
      game.settleClock(now);
      games.push(this.publicGame(game));
    }
    return games.toSorted((a, b) => b.updatedAt - a.updatedAt);
  }

  /**
   * Swap the white and black seats. Each seat keeps its name and token hash, so
   * both players simply change colour and keep the token they already hold.
   */
  swapSeats(id: string, token: string): SwappedSeats {
    const game = this.get(id);
    const before = this.seatForToken(game, token);
    if (!before) throw new UserError(INVALID_SEAT_TOKEN);

    game.swapSeats();
    this.publish(game);
    return { game: this.publicGame(game), seat: before === 'white' ? 'black' : 'white' };
  }

  move(id: string, move: Readonly<MoveInput>, token?: string, note?: string): PublicGame {
    const game = this.get(id);
    const seat = this.resolveMoveSeat(game, token);

    if (seat !== game.turn) {
      throw new UserError(`It is ${game.turn}'s turn, not ${seat}'s.`);
    }

    game.applyMove(move, Date.now(), note);
    this.publish(game);
    return this.publicGame(game);
  }

  resign(id: string, token?: string, seat?: Color): PublicGame {
    const game = this.get(id);
    const acting = this.resolveActionSeat(game, token, seat);
    game.resign(acting);
    this.publish(game);
    return this.publicGame(game);
  }

  draw(id: string, action: DrawAction, token?: string, seat?: Color): PublicGame {
    const game = this.get(id);
    const acting = this.resolveActionSeat(game, token, seat);

    if (action === 'offer') game.offerDraw(acting);
    else if (action === 'accept') game.acceptDraw(acting);
    else game.declineDraw(acting);

    this.publish(game);
    return this.publicGame(game);
  }

  delete(id: string): void {
    const game = this.get(id);
    this.games.delete(game.id);
    this.storage?.remove(game.id);
    this.emit({ type: 'deleted', id: game.id });
  }

  private resolveMoveSeat(game: Game, token: string | undefined): Color {
    if (token) {
      const seat = this.seatForToken(game, token);
      if (!seat) throw new UserError(INVALID_SEAT_TOKEN);
      return seat;
    }

    if (this.isHotseat(game)) return game.turn;

    throw new UserError(
      'A seat token is required. Create or join a game to receive one, then pass it as "token"/"seat_token".'
    );
  }

  private resolveActionSeat(game: Game, token: string | undefined, seat: Color | undefined): Color {
    if (token) {
      const matched = this.seatForToken(game, token);
      if (!matched) throw new UserError(INVALID_SEAT_TOKEN);
      return matched;
    }

    if (!seat) {
      throw new UserError('Pass a seat token, or specify "seat" for a hotseat game.');
    }

    if (game.seats[seat].kind !== 'open') {
      throw new UserError(`The ${seat} seat is claimed; a seat token is required.`);
    }

    return seat;
  }

  /**
   * Resolve a token to a seat. A per-game seat token always wins; otherwise a
   * profile token matches any game where that profile holds a seat, which is
   * what makes one identity work across games.
   */
  private seatForToken(game: Game, token: string): Color | null {
    const hash = hashToken(token);
    if (game.seats.white.tokenHash === hash) return 'white';
    if (game.seats.black.tokenHash === hash) return 'black';

    const profile = this.profiles?.profileForToken(token);
    if (!profile) return null;
    if (game.seats.white.profileId === profile.id) return 'white';
    if (game.seats.black.profileId === profile.id) return 'black';
    return null;
  }

  private requireProfile(id: string): PublicProfile {
    if (!this.profiles) {
      throw new UserError('Profiles are not enabled on this server.');
    }
    return this.profiles.get(id);
  }

  private isHotseat(game: Game): boolean {
    return game.seats.white.kind === 'open' && game.seats.black.kind === 'open';
  }

  private publish(game: Game): void {
    this.storage?.save(game.toSnapshot());
    this.emit({ type: 'game', game: this.publicGame(game) });
  }

  private restore(): void {
    if (!this.storage) return;

    for (const snapshot of this.storage.load()) {
      if (this.games.has(snapshot.id)) continue;
      try {
        this.games.set(snapshot.id, Game.fromSnapshot(snapshot));
      } catch (error) {
        console.error(`Skipping saved game ${snapshot.id}: could not replay its moves.`, error);
      }
    }
  }

  private emit(event: Readonly<StoreEvent>): void {
    this.events.emit(event);
  }

  private evictIfNeeded(): void {
    if (this.games.size < MAX_GAMES) return;

    const all = [...this.games.values()];
    const victim =
      all.filter((game) => !game.isPlaying).toSorted((a, b) => a.createdAt - b.createdAt)[0] ??
      all.toSorted((a, b) => a.createdAt - b.createdAt)[0];

    if (victim) {
      this.games.delete(victim.id);
      this.storage?.remove(victim.id);
      this.emit({ type: 'deleted', id: victim.id });
    }
  }
}
