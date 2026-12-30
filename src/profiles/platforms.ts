import { Chess, type Move } from 'chess.js';

import { UserError } from '../errors.js';
import type { FetchLike, FetchResponse } from '../shared/fetch.js';
import { isFiniteNumber, isRecord } from '../shared/guards.js';
import { httpFetch } from '../shared/http.js';
import { PLATFORM_LABELS } from '../shared/platforms.js';
import type { Game } from '../game.js';
import type {
  ChessPlatform,
  ClockConfig,
  Color,
  ImportGamesResponse,
  MoveClocks,
  PlatformGameListResponse,
  PlatformGamePreview,
  ProfileLink,
  PublicGame,
  PublicProfile
} from '../shared/protocol.js';
import { cleanDisplayName, samePlayerName } from '../shared/text.js';
import type { GameStore } from '../store.js';
import type { ProfileRoutes } from './store.js';

const CHESSCOM_API = 'https://api.chess.com/pub/player';
const LICHESS_API = 'https://lichess.org/api/user';
const LICHESS_GAMES = 'https://lichess.org/api/games/user';
const USER_AGENT = 'Mozilla/5.0 (compatible; chess-mcp; profile-links)';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const MAX_USERNAME = 50;
const DEFAULT_IMPORT_COUNT = 10;
/** Listing and import both cap at this many recent games. */
const MAX_GAME_COUNT = 50;
const MAX_ARCHIVES = 3;

/** The platform half of a link, before the store timestamps it. */
interface PlatformAccount {
  readonly platform: ChessPlatform;
  readonly username: string;
  readonly rating: number | null;
  readonly ratingType: string | null;
  readonly avatarUrl: string | null;
}

interface TextResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly text: string;
}

interface RatingCandidate {
  readonly rating: number;
  readonly type: string;
  readonly games: number;
}

interface GameSource {
  readonly pgn: string;
  readonly playedAt: number | null;
  readonly id: string;
  readonly whiteRating: number | null;
  readonly blackRating: number | null;
  readonly timeClass: string | null;
  readonly termination: string | null;
  readonly whiteRatingDiff: number | null;
  readonly blackRatingDiff: number | null;
  readonly url: string | null;
}

interface ParsedPgn {
  readonly white: string;
  readonly black: string;
  readonly moves: readonly string[];
  readonly initialFen: string;
  readonly result: '1-0' | '0-1' | '1/2-1/2';
  readonly playedAt: number | null;
  readonly opening: string | null;
  readonly termination: string | null;
  readonly whiteRatingDiff: number | null;
  readonly blackRatingDiff: number | null;
  readonly whiteElo: number | null;
  readonly blackElo: number | null;
  readonly clock: ClockConfig | null;
  readonly moveClocks: readonly MoveClocks[] | null;
}

interface PlatformServiceOptions {
  readonly profiles: ProfileRoutes;
  readonly store: Readonly<GameStore>;
  /** Swap the transport in tests; defaults to the shared HTTP client. */
  readonly fetchImpl?: FetchLike;
}

/** The public API surface the profile routes use. */
export interface PlatformRoutes {
  /** Look the username up and save the link; returns the updated profile and the stored link. */
  link(
    profileId: string,
    platform: ChessPlatform,
    username: string
  ): Promise<{ profile: PublicProfile; link: ProfileLink }>;
  unlink(profileId: string, platform: ChessPlatform): PublicProfile;
  /** Finished games available on the linked account, for the selection menu. */
  listGames(
    profileId: string,
    platform: ChessPlatform,
    count?: number
  ): Promise<PlatformGameListResponse>;
  /** Import the newest `count` games, or only the listed game ids. */
  importGames(
    profileId: string,
    platform: ChessPlatform,
    count?: number,
    games?: readonly string[]
  ): Promise<ImportGamesResponse>;
  /**
   * Merge ratings and clocks from the source platform into a finished imported
   * game saved before those fields were recorded. Returns the updated game or
   * null when nothing changed or no matching source game was found.
   */
  refreshGameMetadata(gameId: string): Promise<PublicGame | null>;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Pick the strongest standard rating the account has actually played. Unplayed
 * categories carry a platform default (Lichess reports 1500), which would read
 * as a real rating, so they are excluded and a new account stays "unrated".
 */
function pickRating(candidates: readonly RatingCandidate[]): {
  rating: number | null;
  ratingType: string | null;
} {
  const best = candidates
    .filter((entry) => Number.isFinite(entry.rating) && entry.games > 0)
    .toSorted((a, b) => b.rating - a.rating)[0];
  return best ? { rating: best.rating, ratingType: best.type } : { rating: null, ratingType: null };
}

function normalizeResult(value: unknown): ParsedPgn['result'] | null {
  if (value === '1-0' || value === '0-1' || value === '1/2-1/2') return value;
  return null;
}

/** Lichess game statuses mapped to the labels the selection menu shows. */
const LICHESS_TERMINATIONS: Readonly<Record<string, string>> = {
  mate: 'Checkmate',
  resign: 'Resignation',
  stalemate: 'Stalemate',
  timeout: 'Timeout',
  outoftime: 'Timeout',
  draw: 'Draw',
  abandoned: 'Abandoned',
  cheat: 'Cheat'
};

/** Chess.com's per-side result words mapped to the same labels. */
const CHESSCOM_TERMINATIONS: Readonly<Record<string, string>> = {
  checkmated: 'Checkmate',
  resigned: 'Resignation',
  timeout: 'Timeout',
  abandoned: 'Abandoned',
  stalemate: 'Stalemate',
  agreed: 'Draw',
  repetition: 'Repetition',
  insufficient: 'Insufficient material',
  '50move': '50-move rule',
  timevsinsufficient: 'Timeout vs insufficient material'
};

/** PGN Termination header values that name the ending outright. */
const PGN_TERMINATIONS: Readonly<Record<string, string>> = {
  'time forfeit': 'Timeout',
  abandoned: 'Abandoned',
  'rules infraction': 'Rules infraction'
};

function lichessTermination(status: string): string | null {
  return LICHESS_TERMINATIONS[status.trim().toLowerCase()] ?? null;
}

/** The decisive side's result is "win"; the loser says how the game ended. */
function chessComTermination(whiteResult: unknown, blackResult: unknown): string | null {
  for (const value of [whiteResult, blackResult]) {
    if (typeof value !== 'string') continue;
    const label = CHESSCOM_TERMINATIONS[value.trim().toLowerCase()];
    if (label !== undefined) return label;
  }
  return null;
}

/** Infer the ending from the final position when neither source named one. */
function boardTermination(board: Readonly<Chess>, result: ParsedPgn['result']): string {
  if (board.isCheckmate()) return 'Checkmate';
  if (board.isStalemate()) return 'Stalemate';
  return result === '1/2-1/2' ? 'Draw' : 'Resignation';
}

function terminationFor(
  sourceTermination: string | null,
  headerTermination: string | null,
  board: Readonly<Chess>,
  result: ParsedPgn['result']
): string {
  if (sourceTermination !== null) return sourceTermination;
  if (headerTermination !== null) {
    const key = headerTermination.trim().toLowerCase();
    if (key === 'normal') return boardTermination(board, result);
    const mapped = PGN_TERMINATIONS[key];
    if (mapped !== undefined) return mapped;
  }
  return boardTermination(board, result);
}

/** Parse a numeric PGN tag such as "+8" or "2300"; null when absent or not a number. */
function pgnNumber(value: string | undefined): number | null {
  const text = value?.trim() ?? '';
  if (text.length === 0) return null;
  const parsed = Math.trunc(Number(text.replace('\u2212', '-')));
  return Number.isFinite(parsed) ? parsed : null;
}

/** A rating published as a PGN tag (WhiteElo / BlackElo), or null when unrated. */
function pgnElo(value: string | undefined): number | null {
  const elo = pgnNumber(value);
  return elo !== null && elo > 0 ? elo : null;
}

/** The player ratings to show, preferring the platform payload over the PGN headers. */
function sourceRatings(
  source: Readonly<GameSource>,
  parsed: Readonly<ParsedPgn>
): { whiteRating: number | null; blackRating: number | null } {
  return {
    whiteRating: source.whiteRating ?? parsed.whiteElo,
    blackRating: source.blackRating ?? parsed.blackElo
  };
}

function openingFromHeaders(headers: Readonly<Record<string, string | undefined>>): string | null {
  const opening = headers.Opening?.trim() ?? '';
  if (opening.length > 0) return opening;
  const eco = headers.ECO?.trim() ?? '';
  return eco.length > 0 ? `ECO ${eco}` : null;
}

function pgnPlayedAt(headers: Readonly<Record<string, string>>): number | null {
  const date = headers.UTCDate ?? headers.Date;
  if (!date) return null;
  const dateMatch = /^(\d{4})\.(\d{2})\.(\d{2})$/u.exec(date.trim());
  if (!dateMatch) return null;
  const timeMatch = /^(\d{2}):(\d{2}):(\d{2})$/u.exec((headers.UTCTime ?? '00:00:00').trim());
  if (!timeMatch) return null;

  const millis = Date.UTC(
    Number(dateMatch[1]),
    Number(dateMatch[2]) - 1,
    Number(dateMatch[3]),
    Number(timeMatch[1]),
    Number(timeMatch[2]),
    Number(timeMatch[3])
  );
  return Number.isFinite(millis) ? millis : null;
}

const LIVE_TIME_CONTROL = /^(\d+)(?:\+(\d+))?$/u;
const DAILY_TIME_CONTROL = /^(\d+)\/(\d+)$/u;
const CLOCK_TAG = /\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/u;
const DAY_MS = 86_400_000;

/** Read a PGN `TimeControl` header ("600+0", "180+2", "1/86400") into clock settings. */
function parseTimeControl(value: string | undefined): ClockConfig | null {
  const text = value?.trim() ?? '';
  if (text.length === 0) return null;

  const daily = DAILY_TIME_CONTROL.exec(text);
  if (daily) {
    const days = Number(daily[1]);
    const perMoveMs = Number(daily[2]) * 1_000;
    if (!Number.isFinite(days) || days <= 0 || !Number.isFinite(perMoveMs) || perMoveMs <= 0) {
      return null;
    }
    const bankMs = Math.max(days * DAY_MS, perMoveMs);
    return {
      category: 'daily',
      label: `${days} day${days === 1 ? '' : 's'}`,
      baseMs: bankMs,
      incrementMs: bankMs,
      bankCapMs: bankMs
    };
  }

  const live = LIVE_TIME_CONTROL.exec(text);
  if (!live) return null;
  const baseSeconds = Number(live[1]);
  const incrementSeconds = live[2] === undefined ? 0 : Number(live[2]);
  if (
    !Number.isFinite(baseSeconds) ||
    baseSeconds <= 0 ||
    !Number.isFinite(incrementSeconds) ||
    incrementSeconds < 0
  ) {
    return null;
  }
  const baseMs = baseSeconds * 1_000;
  const incrementMs = incrementSeconds * 1_000;
  const category: ClockConfig['category'] =
    baseMs < 180_000 ? 'bullet' : baseMs < 600_000 ? 'blitz' : 'rapid';
  const label =
    incrementSeconds > 0
      ? `${Math.round(baseSeconds / 60)} + ${incrementSeconds}`
      : `${Math.round(baseSeconds / 60)} min`;
  return { category, label, baseMs, incrementMs };
}

/** Remaining clock time from a `[%clk H:MM:SS]` PGN comment, in milliseconds. */
function parseClockComment(comment: string): number | null {
  const match = CLOCK_TAG.exec(comment);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return Math.max(0, Math.round((hours * 3_600 + minutes * 60 + seconds) * 1_000));
}

/**
 * Remaining-time snapshots after each move from PGN clock comments. Returns
 * null unless every move carries a comment and the game has a time control, so
 * a partial clock never replaces the real timeline.
 */
function pgnMoveClocks(
  moves: readonly Pick<Move, 'color' | 'after'>[],
  comments: ReadonlyMap<string, string>,
  clock: Readonly<ClockConfig> | null
): MoveClocks[] | null {
  if (clock === null || moves.length === 0) return null;
  let whiteMs = clock.baseMs;
  let blackMs = clock.baseMs;
  const snapshots: MoveClocks[] = [];
  for (const move of moves) {
    const remaining = parseClockComment(comments.get(move.after) ?? '');
    if (remaining === null) return null;
    if (move.color === 'w') whiteMs = remaining;
    else blackMs = remaining;
    snapshots.push({ whiteMs, blackMs });
  }
  return snapshots;
}

/**
 * Convert a PGN into the pieces the local game model needs. Unsupported
 * variants (Chess960, atomic, …) and unfinished games return null.
 */
function parsePgn(pgn: string, fallbackPlayedAt: number | null): ParsedPgn | null {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn, { strict: false });
  } catch {
    return null;
  }

  const headers = chess.getHeaders();
  const result = normalizeResult(headers.Result);
  if (!result) return null;

  const variant = headers.Variant?.trim().toLowerCase() ?? '';
  if (
    variant !== '' &&
    variant !== 'standard' &&
    variant !== 'chess' &&
    variant !== 'from position'
  ) {
    return null;
  }

  const history = chess.history({ verbose: true });
  const moves = history.map((move) => move.san);
  if (moves.length === 0) return null;
  const clock = parseTimeControl(headers.TimeControl);
  const comments = new Map(chess.getComments().map((entry) => [entry.fen, entry.comment] as const));
  const moveClocks = pgnMoveClocks(history, comments, clock);

  const initialFen =
    headers.SetUp === '1' && typeof headers.FEN === 'string' && headers.FEN.length > 0
      ? headers.FEN
      : START_FEN;
  try {
    // The store replays into a fresh game, so reject an unreadable start here.
    const start = new Chess(initialFen);
    if (start.fen().length < 20) return null;
  } catch {
    return null;
  }

  return {
    white: cleanDisplayName(headers.White, 'White'),
    black: cleanDisplayName(headers.Black, 'Black'),
    moves,
    initialFen,
    result,
    playedAt: pgnPlayedAt(headers) ?? fallbackPlayedAt,
    opening: openingFromHeaders(headers),
    termination: headers.Termination?.trim() ?? null,
    whiteRatingDiff: pgnNumber(headers.WhiteRatingDiff),
    blackRatingDiff: pgnNumber(headers.BlackRatingDiff),
    whiteElo: pgnElo(headers.WhiteElo),
    blackElo: pgnElo(headers.BlackElo),
    clock,
    moveClocks
  };
}

/** Which seat the linked platform user held, matched against the PGN headers. */
function profileSeat(parsed: Readonly<ParsedPgn>, username: string): Color | null {
  const name = username.trim().toLowerCase();
  if (name.length === 0) return null;
  if (parsed.white.trim().toLowerCase() === name) return 'white';
  if (parsed.black.trim().toLowerCase() === name) return 'black';
  return null;
}

/**
 * Finished imported games are seated straight from a PGN: two humans with no
 * seat tokens. Games saved before ratings and clocks were recorded have gaps.
 */
function isLegacyImport(game: Readonly<Game>): boolean {
  if (game.isPlaying) return false;
  const { white, black } = game.seats;
  if (white.kind !== 'human' || black.kind !== 'human') return false;
  if (white.tokenHash !== undefined || black.tokenHash !== undefined) return false;
  const missingRating = white.rating === undefined || black.rating === undefined;
  return missingRating || game.currentClock === null;
}

/** True when a parsed platform game is the same game as a local import. */
function matchesImportedGame(game: Readonly<Game>, parsed: Readonly<ParsedPgn>): boolean {
  if (
    !samePlayerName(game.seats.white.name, parsed.white) ||
    !samePlayerName(game.seats.black.name, parsed.black)
  ) {
    return false;
  }
  const moves = game.sanMoves;
  return (
    moves.length === parsed.moves.length && moves.every((san, index) => san === parsed.moves[index])
  );
}

/** Build the selection-menu entry, including the final position for the board. */
function previewGame(
  source: Readonly<GameSource>,
  platform: ChessPlatform,
  store: Readonly<GameStore>
): PlatformGamePreview | null {
  const parsed = parsePgn(source.pgn, source.playedAt);
  if (!parsed) return null;

  const board = new Chess(parsed.initialFen);
  try {
    for (const san of parsed.moves) board.move(san);
  } catch {
    return null;
  }

  return {
    id: source.id || `${platform}-${parsed.playedAt ?? 0}-${parsed.white}-${parsed.black}`,
    platform,
    white: parsed.white,
    black: parsed.black,
    ...sourceRatings(source, parsed),
    // Filled in by withAvatars when the listing is returned.
    whiteAvatarUrl: null,
    blackAvatarUrl: null,
    result: parsed.result,
    playedAt: parsed.playedAt,
    timeClass: source.timeClass,
    opening: parsed.opening,
    moveCount: Math.ceil(parsed.moves.length / 2),
    termination: terminationFor(source.termination, parsed.termination, board, parsed.result),
    whiteRatingDiff: source.whiteRatingDiff ?? parsed.whiteRatingDiff,
    blackRatingDiff: source.blackRatingDiff ?? parsed.blackRatingDiff,
    url: source.url,
    fen: board.fen(),
    importedGameId: store.findEquivalentGame(parsed.white, parsed.black, parsed.moves)
  };
}

/**
 * Reads public Chess.com / Lichess profiles (rating and avatar) and imports
 * finished games into the local store. Both APIs are read-only and need no
 * credentials; nothing here writes to the remote account.
 */
export class PlatformService implements PlatformRoutes {
  private readonly profiles: ProfileRoutes;
  private readonly store: Readonly<GameStore>;
  private readonly fetchImpl: FetchLike;
  /** Chess.com avatars by lowercase username; null means the player has none. */
  private readonly avatarCache = new Map<string, string | null>();
  /** In-flight avatar lookups, so duplicate players in one listing fetch once. */
  private readonly avatarLookups = new Map<string, Promise<string | null>>();
  /** Imported games whose metadata refresh was already attempted this session. */
  private readonly refreshAttempts = new Set<string>();

  constructor(options: Readonly<PlatformServiceOptions>) {
    this.profiles = options.profiles;
    this.store = options.store;
    this.fetchImpl = options.fetchImpl ?? httpFetch;
  }

  async link(
    profileId: string,
    platform: ChessPlatform,
    username: string
  ): Promise<{ profile: PublicProfile; link: ProfileLink }> {
    const cleaned = username.trim();
    if (cleaned.length === 0) {
      throw new UserError(`Enter your ${PLATFORM_LABELS[platform]} username.`);
    }
    if (cleaned.length > MAX_USERNAME) {
      throw new UserError(`Usernames must be ${MAX_USERNAME} characters or fewer.`);
    }

    const account = await this.lookup(platform, cleaned);
    if (platform === 'chesscom') {
      // The link lookup already knows this player's avatar; seed the cache so
      // their games do not trigger a second profile request.
      this.avatarCache.set(account.username.trim().toLowerCase(), account.avatarUrl);
      this.avatarCache.set(cleaned.toLowerCase(), account.avatarUrl);
    }
    const now = Date.now();
    const link: ProfileLink = {
      platform,
      username: account.username,
      rating: account.rating,
      ratingType: account.ratingType,
      avatarUrl: account.avatarUrl,
      linkedAt: now,
      updatedAt: now
    };
    return this.profiles.setLink(profileId, link);
  }

  unlink(profileId: string, platform: ChessPlatform): PublicProfile {
    return this.profiles.removeLink(profileId, platform);
  }

  async listGames(
    profileId: string,
    platform: ChessPlatform,
    count: number = DEFAULT_IMPORT_COUNT
  ): Promise<PlatformGameListResponse> {
    const link = this.requireLink(profileId, platform);
    const limit = Math.min(MAX_GAME_COUNT, Math.max(1, Math.trunc(count)));
    const sources = await this.fetchGames(platform, link.username, limit);
    const games = sources
      .map((source) => previewGame(source, platform, this.store))
      .filter((game): game is PlatformGamePreview => game !== null);
    const withAvatars = await this.withAvatars(games, platform);
    return { platform, username: link.username, games: withAvatars };
  }

  async importGames(
    profileId: string,
    platform: ChessPlatform,
    count: number = DEFAULT_IMPORT_COUNT,
    games?: readonly string[]
  ): Promise<ImportGamesResponse> {
    const link = this.requireLink(profileId, platform);
    const selected = games !== undefined && games.length > 0 ? new Set(games) : null;
    // A selection may reference a game from a longer listing than the import
    // count default, so read the full window and filter it by id.
    const limit = selected
      ? MAX_GAME_COUNT
      : Math.min(MAX_GAME_COUNT, Math.max(1, Math.trunc(count)));
    const sources = await this.fetchGames(platform, link.username, limit);
    const wanted = selected ? sources.filter((source) => selected.has(source.id)) : sources;
    if (selected && wanted.length === 0) {
      throw new UserError('Those games are no longer available. Refresh the list and try again.');
    }

    const gameIds: string[] = [];
    let imported = 0;
    let skipped = selected ? Math.max(0, selected.size - wanted.length) : 0;
    for (const source of wanted) {
      const parsed = parsePgn(source.pgn, source.playedAt);
      if (!parsed) {
        skipped += 1;
        continue;
      }
      const game = this.store.importGame({
        white: parsed.white,
        black: parsed.black,
        moves: parsed.moves,
        result: parsed.result,
        initialFen: parsed.initialFen,
        playedAt: parsed.playedAt ?? undefined,
        profileId,
        profileColor: profileSeat(parsed, link.username),
        ...sourceRatings(source, parsed),
        clock: parsed.clock,
        moveClocks: parsed.moveClocks
      });
      if (game) {
        imported += 1;
        gameIds.push(game.id);
      } else {
        // An equivalent finished game is already saved locally.
        skipped += 1;
      }
    }

    return { platform, imported, skipped, gameIds };
  }

  /**
   * Add Chess.com player avatars to a listing. Lookups are deduplicated per
   * player and cached for the process, so a refresh costs no extra requests.
   * Lichess publishes no avatars; its rows keep the UI fallback.
   */
  async refreshGameMetadata(gameId: string): Promise<PublicGame | null> {
    let game: Game;
    try {
      game = this.store.get(gameId);
    } catch {
      return null;
    }
    if (!isLegacyImport(game)) return null;
    if (this.refreshAttempts.has(game.id)) return null;
    this.refreshAttempts.add(game.id);

    const profileId = game.seats.white.profileId ?? game.seats.black.profileId;
    if (!profileId) return null;

    const listings = await Promise.all(
      this.profiles.links(profileId).map(async (link) => {
        try {
          return await this.fetchGames(link.platform, link.username, MAX_GAME_COUNT);
        } catch {
          return null;
        }
      })
    );
    let fetched = false;
    for (const sources of listings) {
      if (sources === null) continue;
      fetched = true;
      for (const source of sources) {
        const parsed = parsePgn(source.pgn, source.playedAt);
        if (!parsed || !matchesImportedGame(game, parsed)) continue;
        return this.store.refreshImportedGame(game.id, {
          ...sourceRatings(source, parsed),
          clock: parsed.clock,
          moveClocks: parsed.moveClocks
        });
      }
    }
    if (!fetched) this.refreshAttempts.delete(game.id);
    return null;
  }

  private async withAvatars(
    games: readonly PlatformGamePreview[],
    platform: ChessPlatform
  ): Promise<readonly PlatformGamePreview[]> {
    if (platform !== 'chesscom' || games.length === 0) return games;

    const names = new Set<string>();
    for (const game of games) {
      names.add(game.white);
      names.add(game.black);
    }
    await Promise.all([...names].map((name) => this.chessComAvatar(name)));

    return games.map((game) => ({
      ...game,
      whiteAvatarUrl: this.avatarCache.get(game.white.trim().toLowerCase()) ?? null,
      blackAvatarUrl: this.avatarCache.get(game.black.trim().toLowerCase()) ?? null
    }));
  }

  private chessComAvatar(username: string): Promise<string | null> {
    const name = username.trim();
    const key = name.toLowerCase();
    if (key.length === 0) return Promise.resolve(null);
    if (this.avatarCache.has(key)) return Promise.resolve(this.avatarCache.get(key) ?? null);
    const pending = this.avatarLookups.get(key);
    if (pending !== undefined) return pending;

    const lookup = (async (): Promise<string | null> => {
      try {
        const player = await this.json(`${CHESSCOM_API}/${encodeURIComponent(name)}`, true);
        const avatar = isRecord(player) ? isHttpUrl(player.avatar) : null;
        this.avatarCache.set(key, avatar);
        return avatar;
      } catch {
        // A failed lookup keeps the initial fallback and retries next listing
        // instead of caching the failure.
        return null;
      } finally {
        this.avatarLookups.delete(key);
      }
    })();
    this.avatarLookups.set(key, lookup);
    return lookup;
  }

  private requireLink(profileId: string, platform: ChessPlatform): ProfileLink {
    const link = this.profiles.links(profileId).find((entry) => entry.platform === platform);
    if (!link) {
      throw new UserError(`Link a ${PLATFORM_LABELS[platform]} account before importing games.`);
    }
    return link;
  }

  private lookup(platform: ChessPlatform, username: string): Promise<PlatformAccount> {
    if (platform === 'chesscom') return this.lookupChessCom(username);
    return this.lookupLichess(username);
  }

  private async lookupChessCom(username: string): Promise<PlatformAccount> {
    const encoded = encodeURIComponent(username);
    const player = await this.json(`${CHESSCOM_API}/${encoded}`, true);
    if (!isRecord(player)) {
      throw new UserError(`Chess.com user "${username}" was not found.`);
    }

    const stats = await this.json(`${CHESSCOM_API}/${encoded}/stats`, true);
    const candidates: RatingCandidate[] = [];
    if (isRecord(stats)) {
      for (const [key, type] of [
        ['chess_bullet', 'bullet'],
        ['chess_blitz', 'blitz'],
        ['chess_rapid', 'rapid'],
        ['chess_daily', 'daily']
      ] as const) {
        const entry = stats[key];
        if (!isRecord(entry)) continue;
        const last = entry.last;
        if (!isRecord(last) || !isFiniteNumber(last.rating)) continue;
        const record = entry.record;
        const games =
          isRecord(record) &&
          isFiniteNumber(record.win) &&
          isFiniteNumber(record.loss) &&
          isFiniteNumber(record.draw)
            ? record.win + record.loss + record.draw
            : 0;
        candidates.push({ rating: last.rating, type, games });
      }
    }

    const picked = pickRating(candidates);
    return {
      platform: 'chesscom',
      username:
        typeof player.username === 'string' && player.username.length > 0
          ? player.username
          : username,
      rating: picked.rating,
      ratingType: picked.ratingType,
      avatarUrl: isHttpUrl(player.avatar)
    };
  }

  private async lookupLichess(username: string): Promise<PlatformAccount> {
    const encoded = encodeURIComponent(username);
    const user = await this.json(`${LICHESS_API}/${encoded}`, true);
    if (!isRecord(user)) {
      throw new UserError(`Lichess user "${username}" was not found.`);
    }

    const perfs = user.perfs;
    const candidates: RatingCandidate[] = [];
    if (isRecord(perfs)) {
      for (const type of ['bullet', 'blitz', 'rapid', 'classical'] as const) {
        const entry = perfs[type];
        if (!isRecord(entry) || !isFiniteNumber(entry.rating)) continue;
        const games = isFiniteNumber(entry.games) ? entry.games : 0;
        candidates.push({ rating: entry.rating, type, games });
      }
    }

    const picked = pickRating(candidates);
    return {
      platform: 'lichess',
      username:
        typeof user.username === 'string' && user.username.length > 0 ? user.username : username,
      rating: picked.rating,
      ratingType: picked.ratingType,
      // Lichess does not publish account pictures, so a linked Lichess account
      // leaves the avatar to the local profile.
      avatarUrl: null
    };
  }

  private fetchGames(
    platform: ChessPlatform,
    username: string,
    limit: number
  ): Promise<GameSource[]> {
    if (platform === 'lichess') return this.fetchLichessGames(username, limit);
    return this.fetchChessComGames(username, limit);
  }

  private async fetchLichessGames(username: string, limit: number): Promise<GameSource[]> {
    const query = new URLSearchParams({
      max: String(limit),
      pgnInJson: 'true',
      clocks: 'true',
      evals: 'false',
      opening: 'true',
      rated: 'true'
    });
    const response = await this.request(
      `${LICHESS_GAMES}/${encodeURIComponent(username)}?${query.toString()}`,
      'application/x-ndjson'
    );
    if (!response.ok) {
      throw new UserError(
        `Lichess returned ${response.status} while listing games for "${username}".`
      );
    }

    const sources: GameSource[] = [];
    for (const line of response.text.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      const parsed = parseJson(trimmed);
      if (!isRecord(parsed)) continue;

      const pgn = parsed.pgn;
      if (typeof pgn !== 'string' || pgn.length === 0) continue;
      const status = typeof parsed.status === 'string' ? parsed.status : '';
      if (status === 'started' || status === 'aborted') continue;
      const variant = typeof parsed.variant === 'string' ? parsed.variant : '';
      if (variant !== '' && variant !== 'standard') continue;

      const id = typeof parsed.id === 'string' ? parsed.id : '';
      const players = parsed.players;
      const white = isRecord(players) ? players.white : null;
      const black = isRecord(players) ? players.black : null;
      const whiteRating = isRecord(white) && isFiniteNumber(white.rating) ? white.rating : null;
      const blackRating = isRecord(black) && isFiniteNumber(black.rating) ? black.rating : null;
      const whiteRatingDiff =
        isRecord(white) && isFiniteNumber(white.ratingDiff) ? white.ratingDiff : null;
      const blackRatingDiff =
        isRecord(black) && isFiniteNumber(black.ratingDiff) ? black.ratingDiff : null;
      const timeClass =
        typeof parsed.speed === 'string'
          ? parsed.speed
          : typeof parsed.perf === 'string'
            ? parsed.perf
            : null;

      sources.push({
        pgn,
        playedAt: isFiniteNumber(parsed.createdAt) ? parsed.createdAt : null,
        id,
        whiteRating,
        blackRating,
        timeClass,
        termination: lichessTermination(status),
        whiteRatingDiff,
        blackRatingDiff,
        url: id.length > 0 ? `https://lichess.org/${id}` : null
      });
      if (sources.length >= limit) break;
    }
    return sources;
  }

  private async fetchChessComGames(username: string, limit: number): Promise<GameSource[]> {
    const encoded = encodeURIComponent(username);
    const archives = await this.json(`${CHESSCOM_API}/${encoded}/games/archives`, true);
    const rawArchives = isRecord(archives) ? archives.archives : null;
    const list: readonly unknown[] = Array.isArray(rawArchives) ? rawArchives : [];

    const urls: string[] = [];
    for (const entry of list) {
      if (typeof entry === 'string') urls.push(entry);
    }
    if (urls.length === 0) {
      throw new UserError(`Chess.com has not published any games for "${username}".`);
    }

    const monthly = await Promise.all(
      urls
        .slice(-MAX_ARCHIVES)
        .toReversed()
        .map((url) => this.json(url, true))
    );
    const sources: GameSource[] = [];
    for (const archive of monthly) {
      if (!isRecord(archive)) continue;
      const rawGames = archive.games;
      const games: readonly unknown[] = Array.isArray(rawGames) ? rawGames : [];

      for (let index = games.length - 1; index >= 0; index -= 1) {
        const entry = games[index];
        if (!isRecord(entry)) continue;
        if (entry.rules !== 'chess') continue;
        const pgn = entry.pgn;
        if (typeof pgn !== 'string' || pgn.length === 0) continue;

        const white = entry.white;
        const black = entry.black;
        const whiteRating = isRecord(white) && isFiniteNumber(white.rating) ? white.rating : null;
        const blackRating = isRecord(black) && isFiniteNumber(black.rating) ? black.rating : null;
        const url = typeof entry.url === 'string' ? entry.url : null;

        sources.push({
          pgn,
          playedAt: isFiniteNumber(entry.end_time) ? entry.end_time * 1_000 : null,
          id: typeof entry.uuid === 'string' ? entry.uuid : (url ?? ''),
          whiteRating,
          blackRating,
          termination: chessComTermination(
            isRecord(white) ? white.result : null,
            isRecord(black) ? black.result : null
          ),
          whiteRatingDiff: null,
          blackRatingDiff: null,
          timeClass: typeof entry.time_class === 'string' ? entry.time_class : null,
          url
        });
        if (sources.length >= limit) return sources;
      }
    }
    return sources;
  }

  /** Read JSON, treating a 404 as "not found" only when the caller allows it. */
  private async json(url: string, allowNotFound = false): Promise<unknown> {
    const response = await this.request(url);
    if (!response.ok) {
      if (allowNotFound && response.status === 404) return null;
      throw new UserError(`The platform API returned ${response.status} for ${url}.`);
    }
    return parseJson(response.text);
  }

  private async request(url: string, accept?: string): Promise<TextResponse> {
    const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
    if (accept) headers.Accept = accept;

    let response: FetchResponse;
    try {
      response = await this.fetchImpl(url, { headers });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new UserError(`Could not reach the platform API: ${detail}`);
    }
    const text = await response.text();
    return { ok: response.ok, status: response.status, text };
  }
}
