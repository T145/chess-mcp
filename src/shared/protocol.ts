import type { CoachState } from './coach.js';
import type { CourseProgress, PublicCourse } from './course.js';

export type Color = 'white' | 'black';
export type SeatKind = 'human' | 'llm' | 'bot' | 'open';
export type GamePhase = 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'resigned' | 'timeout';
export type DrawAction = 'offer' | 'accept' | 'decline';
export type CreateGameColor = Color | 'random' | 'none';
export type TimeControlCategory = 'bullet' | 'blitz' | 'rapid' | 'daily';

/** A time control as chosen when the game is created. */
export interface ClockConfig {
  readonly category: TimeControlCategory;
  readonly label: string;
  readonly baseMs: number;
  readonly incrementMs: number;
  /**
   * Ceiling for a player's remaining time. Daily games use it to model a
   * "N days per move" allowance instead of a growing bank.
   */
  readonly bankCapMs?: number;
}

/** Live clock state: each colour's bank plus when the current turn started. */
export interface GameClock extends ClockConfig {
  readonly whiteMs: number;
  readonly blackMs: number;
  /** Colour whose clock is running. */
  readonly turn: Color;
  /** Epoch ms when the side to move started thinking; null once the game ends. */
  readonly turnStartedAt: number | null;
}

export interface PublicSeat {
  readonly kind: SeatKind;
  readonly name: string;
  /** Profile that holds this seat, when it was claimed with a profile token. */
  readonly profileId?: string;
  /** Rating recorded for the player in the game, e.g. from an imported PGN. */
  readonly rating?: number;
  /** Present when a bot holds the seat. The seed stays on the server. */
  readonly bot?: PublicBotSeat;
}

/** The public half of a bot seat: who it is and at what relative strength. */
interface PublicBotSeat {
  readonly presetId: string;
  readonly rating: number;
}

/**
 * The private half of a bot seat, stored with the game. `seed` makes the bot's
 * choices reproducible per game: the same seed and position produce the same
 * move, while a fresh seat plays a fresh game.
 */
export interface BotSeatInfo extends PublicBotSeat {
  readonly seed: number;
}

/**
 * A local identity. Accounts are created with a username and password; the
 * password hash never leaves the server. `username` is absent on legacy
 * token-only profiles created before accounts existed.
 */
/**
 * External chess services an account can link. Ratings and avatars are fetched
 * from the platform's public API and cached on the link.
 */
export type ChessPlatform = 'chesscom' | 'lichess';

/** A linked Chess.com or Lichess account and the profile data read from it. */
export interface ProfileLink {
  readonly platform: ChessPlatform;
  readonly username: string;
  /** Best published rating among the standard time controls; null when unrated. */
  readonly rating: number | null;
  /** Time control the rating belongs to, e.g. "blitz". */
  readonly ratingType: string | null;
  /** Platform avatar; null when the platform does not publish one. */
  readonly avatarUrl: string | null;
  readonly linkedAt: number;
  readonly updatedAt: number;
}

export interface PublicProfile {
  readonly id: string;
  readonly username?: string;
  readonly name: string;
  /**
   * Avatar image: an `https:` URL or an uploaded `data:image/...` payload.
   * When the account has no picture of its own, a linked platform's avatar is
   * used; null when neither exists, in which case the UI shows an initial.
   */
  readonly imageUrl: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  /** Linked Chess.com / Lichess accounts, oldest link first. */
  readonly links?: readonly ProfileLink[];
}

export interface LinkProfileRequest {
  readonly platform: ChessPlatform;
  readonly username: string;
}

/**
 * One finished game available on a linked platform, enough to preview a board
 * and choose it for import without transferring the full PGN twice.
 */
export interface PlatformGamePreview {
  /** Stable platform game id (Lichess game id, Chess.com uuid). */
  readonly id: string;
  readonly platform: ChessPlatform;
  readonly white: string;
  readonly black: string;
  readonly whiteRating: number | null;
  readonly blackRating: number | null;
  /** Platform avatar URL for each player; null when the platform publishes none. */
  readonly whiteAvatarUrl: string | null;
  readonly blackAvatarUrl: string | null;
  readonly result: '1-0' | '0-1' | '1/2-1/2';
  readonly playedAt: number | null;
  /** Platform time class, e.g. "blitz". */
  readonly timeClass: string | null;
  /** Opening name (or ECO code) from the game's PGN headers, when published. */
  readonly opening: string | null;
  /** Full moves in the game (half-moves rounded up). */
  readonly moveCount: number;
  /** How the game ended, e.g. "Resignation", "Checkmate", or "Timeout". */
  readonly termination: string | null;
  /** Rating change published for each player; null when unrated or unavailable. */
  readonly whiteRatingDiff: number | null;
  readonly blackRatingDiff: number | null;
  readonly url: string | null;
  /** Final-position FEN, for the selection menu's board preview. */
  readonly fen: string;
  /** Local game id when this exact finished game is already in the library. */
  readonly importedGameId: string | null;
}

export interface PlatformGameListResponse {
  readonly platform: ChessPlatform;
  readonly username: string;
  /** Finished standard games, newest first, up to the requested limit. */
  readonly games: readonly PlatformGamePreview[];
}

export interface PlatformGamesQuery {
  readonly platform: ChessPlatform;
  /** How many recent games to list; the server caps it. */
  readonly count?: number;
}

export interface ImportGamesRequest {
  readonly platform: ChessPlatform;
  /** How many recent games to import; the server caps it. */
  readonly count?: number;
  /** Specific platform game ids from a listing; omit to import the newest count. */
  readonly games?: readonly string[];
}

export interface ImportGamesResponse {
  readonly platform: ChessPlatform;
  readonly imported: number;
  /** Games already present locally, or skipped because the PGN was unsupported. */
  readonly skipped: number;
  readonly gameIds: readonly string[];
}

export interface SignupRequest {
  readonly username: string;
  readonly password: string;
  /** Display name; defaults to the username. */
  readonly name?: string;
}

export interface SigninRequest {
  readonly username: string;
  readonly password: string;
}

/** The signed-in account, or null when the request has no valid session. */
export interface SessionResponse {
  readonly profile: PublicProfile | null;
}

export interface SignupResponse {
  readonly profile: PublicProfile;
}

export interface SigninResponse {
  readonly profile: PublicProfile;
}

/** Update a profile's display name and/or avatar; omitted fields are unchanged. */
export interface UpdateProfileRequest {
  readonly name?: string;
  readonly imageUrl?: string | null;
}

/**
 * Longest accepted `imageUrl`. The web app inlines uploads up to 256 KB, which
 * becomes roughly 350 KB of base64 plus the data-URL header.
 */
export const PROFILE_IMAGE_MAX_LENGTH = 400_000;

/** Per-account display preferences; fields are null until the user picks one. */
export interface PreferencesResponse {
  /** Piece-theme id, e.g. "default" or "kiwen-suwi". */
  readonly pieceThemeId: string | null;
  /** Board theme id, e.g. "board-green"; null uses the built-in board. */
  readonly boardThemeId: string | null;
  /** Backdrop id, e.g. "bg-d65et"; null leaves the board on a plain surface. */
  readonly boardBackgroundId: string | null;
}

/** Omitting a field leaves it unchanged; null clears it. */
export interface UpdatePreferencesRequest {
  readonly pieceThemeId?: string | null;
  readonly boardThemeId?: string | null;
  readonly boardBackgroundId?: string | null;
}

export interface ProfileResponse {
  readonly profile: PublicProfile;
  /** Games in which this profile currently holds a seat. */
  readonly games: readonly PublicGame[];
}

export interface MoveClocks {
  readonly whiteMs: number;
  readonly blackMs: number;
}

export interface MoveRecord {
  readonly san: string;
  readonly from: string;
  readonly to: string;
  readonly color: Color;
  readonly promotion?: string;
  /**
   * Clock banks after this move was played. Present for timed games, so the
   * review can show the clock as it stood at any point in the game.
   */
  readonly clocks?: MoveClocks;
  /**
   * Optional reasoning the mover attached to this move (empty for human moves).
   * It is private to the mover while the game is running: agents only receive
   * their own notes, and the web app receives none until the game is over.
   */
  readonly note?: string;
}

export interface GameStatus {
  readonly phase: GamePhase;
  readonly winner: Color | null;
  readonly reason: string;
}

export interface PublicGame {
  readonly id: string;
  /** FEN the game started from; used for opening-book matching on the client. */
  readonly initialFen: string;
  readonly fen: string;
  readonly turn: Color;
  readonly inCheck: boolean;
  readonly status: GameStatus;
  readonly seats: Readonly<Record<Color, PublicSeat>>;
  readonly moves: readonly MoveRecord[];
  readonly lastMove: MoveRecord | null;
  readonly drawOffer: Color | null;
  readonly legalMoves: readonly string[];
  readonly pgn: string;
  /** Null when the game was created without a clock. */
  readonly clock: GameClock | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** An opening name and its ECO code, as published by the opening-book data. */
export interface OpeningInfo {
  readonly eco: string;
  readonly name: string;
}

/** Move labels produced by the review engine, best-to-worst display order. */
export const MOVE_QUALITIES = [
  'book',
  'ingenious',
  'brilliant',
  'great',
  'best',
  'excellent',
  // Tricky relabels the good and inaccuracy bands it sits above.
  'tricky',
  'good',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
  'forced'
] as const;

export type MoveQuality = (typeof MOVE_QUALITIES)[number];

export interface MoveReview {
  /** 1-based ply (half-move) number. */
  readonly ply: number;
  readonly color: Color;
  readonly san: string;
  readonly uci: string;
  readonly quality: MoveQuality;
  /**
   * Evaluation before the move, in centipawns from White's point of view. Mate
   * scores encode the distance in moves below ±MATE_CP.
   */
  readonly evalBeforeCp: number;
  /**
   * Evaluation after the move, in centipawns from White's point of view. Mate
   * scores encode the distance in moves below ±MATE_CP.
   */
  readonly evalAfterCp: number;
  /** Centipawns lost by the mover (never negative). */
  readonly cpLoss: number;
  /** Win probability for the mover before the move, 0-100. */
  readonly winBefore: number;
  /** Win probability for the mover after the move, 0-100. */
  readonly winAfter: number;
  /** Per-move accuracy, 0-100. */
  readonly accuracy: number;
  readonly bestMoveUci: string | null;
  readonly bestMoveSan: string | null;
  readonly pv: readonly string[];
  readonly depth: number;
  /** Deepest named book position reached by this move, if the game was in book. */
  readonly opening?: OpeningInfo | null;
  /**
   * The engine-derived label that was replaced by "book", so cached reviews can
   * be re-annotated (or un-booked) without running Stockfish again.
   */
  readonly baseQuality?: MoveQuality;
}

export interface ReviewSummary {
  readonly version: 1;
  /**
   * Version of the review computation that produced this summary. Reviews
   * without it (or an older value) are re-analysed on demand, because labels
   * and mate distances cannot be recomputed from the stored engine data.
   */
  readonly classifier?: number;
  readonly gameId: string;
  readonly moveCount: number;
  readonly engineName: string;
  readonly depth: number;
  readonly createdAt: number;
  readonly durationMs: number;
  readonly accuracy: Readonly<Record<Color, number>>;
  readonly counts: Readonly<Record<Color, Record<MoveQuality, number>>>;
  /**
   * White-POV centipawn evaluation after 0..n plies (index 0 is the start).
   * Mate scores sit in the ±MATE_CP window with the distance in moves below
   * the sentinel, so closer mates score higher and the eval bar can name them.
   */
  readonly evalGraph: readonly number[];
  readonly moves: readonly MoveReview[];
  /** Deepest opening named by the book, or null when the game left theory early. */
  readonly opening?: OpeningInfo | null;
  /**
   * Identity of the dataset used for book labels (the upstream commit). Absent
   * on reviews saved before opening detection existed, or null when the book was
   * unavailable; either way the labels are refreshed once a book is loaded.
   */
  readonly book?: string | null;
}

type ReviewPhase = 'idle' | 'queued' | 'running' | 'complete' | 'failed';

export interface ReviewState {
  readonly gameId: string;
  readonly phase: ReviewPhase;
  /** Positions analyzed so far, and the total number of positions. */
  readonly done: number;
  readonly total: number;
  readonly review: ReviewSummary | null;
  readonly error: string | null;
}

type EnginePhase = 'available' | 'installing' | 'unavailable' | 'failed';

type OpeningPhase = 'disabled' | 'idle' | 'downloading' | 'ready' | 'failed';

/** Provenance of the downloaded opening data. */
export interface OpeningSource {
  readonly name: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly sourceUrl: string;
  readonly commit: string;
}

export interface OpeningStatus {
  readonly phase: OpeningPhase;
  /** Number of positions in the loaded book, 0 until it is ready. */
  readonly positions: number;
  readonly source: OpeningSource | null;
  readonly error: string | null;
}

interface EngineDownload {
  readonly receivedBytes: number;
  readonly totalBytes: number;
  /** Null while the total size is unknown. */
  readonly percent: number | null;
}

export interface EngineStatus {
  readonly phase: EnginePhase;
  readonly name: string | null;
  readonly version: string | null;
  readonly path: string | null;
  /** True when the binary was fetched into the app's data directory. */
  readonly managed: boolean;
  readonly depth: number;
  readonly download: EngineDownload | null;
  readonly error: string | null;
}

export type WsServerMessage =
  | { readonly type: 'hello'; readonly serverTime: number }
  /** Answer to the client's liveness ping; a missing pong means the server hung. */
  | { readonly type: 'pong' }
  | { readonly type: 'snapshot'; readonly games: readonly PublicGame[] }
  | { readonly type: 'game'; readonly game: PublicGame }
  | { readonly type: 'deleted'; readonly id: string }
  | { readonly type: 'review'; readonly id: string; readonly review: ReviewState }
  | { readonly type: 'engine'; readonly engine: EngineStatus }
  | { readonly type: 'coach'; readonly id: string; readonly coach: CoachState | null }
  | { readonly type: 'courses'; readonly courses: readonly PublicCourse[] }
  | { readonly type: 'course'; readonly course: PublicCourse }
  | { readonly type: 'course-deleted'; readonly id: string }
  | { readonly type: 'course-progress'; readonly progress: CourseProgress };

/** The only message the browser sends: a liveness ping the server answers with `pong`. */
export type WsClientMessage = { readonly type: 'ping' };

/** Who claims a seat: a person, or an agent playing over HTTP. Never a bot. */
export type CreatorKind = 'human' | 'llm';

export interface CreateGameRequest {
  readonly name: string;
  readonly color: CreateGameColor;
  /**
   * Kind of the seat the creator claims. Defaults to "human"; an agent that
   * creates a game over HTTP passes "llm" so its seat is labelled as one.
   */
  readonly kind?: CreatorKind;
  /** Preset id such as "10+5", or omit/null for an untimed game. */
  readonly timeControl?: string | null;
  /** Starting position as a FEN; omit or pass null for the standard start. */
  readonly fen?: string | null;
  /** Profile token; when valid, its name and id are attached to the seat. */
  readonly profileToken?: string | null;
  /** Seat a bot in the game when the game is created. */
  readonly bot?: BotSeatRequest | null;
  /**
   * One or two bots to seat on explicit sides, for a game that has no human
   * seat (`color: "none"`). Use this to watch a bot-vs-bot game. Cannot be
   * combined with `bot`.
   */
  readonly bots?: readonly BotSeatRequest[] | null;
}

/** Ask the server to seat a bot, optionally with a rating, seed, and side. */
export interface BotSeatRequest {
  readonly presetId: string;
  /** Relative rating; must be one of the preset's levels when it has a ladder. */
  readonly rating?: number;
  /** Fixed seed for reproducible play; a random seed is generated otherwise. */
  readonly seed?: number;
  /** Side for the bot; defaults to the side the human did not take. */
  readonly seat?: Color;
}

export interface JoinSeatRequest {
  readonly name: string;
  readonly seat: Color;
  /** Kind of the seat being claimed; defaults to "human", agents pass "llm". */
  readonly kind?: CreatorKind;
  /** Profile token; when valid, its name and id are attached to the seat. */
  readonly profileToken?: string | null;
}

export type MoveInput =
  | string
  | {
      readonly from: string;
      readonly to: string;
      readonly promotion?: 'q' | 'r' | 'b' | 'n';
    };

export interface MoveRequest {
  readonly move: MoveInput;
  readonly token?: string;
  /**
   * Optional reasoning for this move. It is saved with the move and readable by
   * the mover (not the opponent) until the game ends, when it joins the PGN.
   */
  readonly note?: string;
}

export interface DrawRequest {
  readonly action: DrawAction;
  readonly token?: string;
  readonly seat?: Color;
}

export interface ResignRequest {
  readonly token?: string;
  readonly seat?: Color;
}

export interface CreateGameResponse {
  readonly game: PublicGame;
  readonly seat: Color | null;
  readonly token: string | null;
}

export interface JoinGameResponse {
  readonly game: PublicGame;
  readonly seat: Color;
  readonly token: string;
}

export interface SwapSeatsRequest {
  readonly token?: string;
}

export interface SwapSeatsResponse {
  readonly game: PublicGame;
  /** The seat the caller holds after the swap. */
  readonly seat: Color;
}
