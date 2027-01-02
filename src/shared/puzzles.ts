import type { Color } from './protocol.js';

/**
 * Lifecycle of the downloaded puzzle index. `importing` covers the pass that
 * streams the compressed Lichess CSV into SQLite, which is separate from the
 * byte download so the UI can report both phases honestly.
 */
type PuzzlePhase = 'disabled' | 'idle' | 'downloading' | 'importing' | 'ready' | 'failed';

/** Provenance of the downloaded puzzle data. */
export interface PuzzleSource {
  readonly name: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly sourceUrl: string;
}

export interface PuzzleProgress {
  readonly receivedBytes: number;
  /** 0 while the server has no Content-Length; null percent then. */
  readonly totalBytes: number;
  readonly percent: number | null;
  /** Rows kept so far while importing. */
  readonly rows: number;
}

export interface PuzzleStatus {
  readonly phase: PuzzlePhase;
  /** Number of puzzles in the local index. */
  readonly count: number;
  readonly source: PuzzleSource | null;
  readonly error: string | null;
  readonly progress: PuzzleProgress | null;
}

/** The from/to squares of a move already played, for board highlighting. */
export interface PuzzleMove {
  readonly from: string;
  readonly to: string;
}

/**
 * The safe client view of a puzzle. The solution (`moves`) stays on the server;
 * the client only receives the position the solver starts from.
 */
export interface PuzzleView {
  readonly id: string;
  /** Position with the solver to move, after the opponent's setup move. */
  readonly fen: string;
  readonly solverColor: Color;
  /** The puzzle's rating; null for unrated source puzzles such as Chess.com's. */
  readonly rating: number | null;
  readonly themes: readonly string[];
  readonly openingTags: readonly string[];
  readonly gameUrl: string | null;
  /** The opponent's setup move, so the board can highlight it. */
  readonly lastMove: PuzzleMove | null;
  readonly source: string;
  /** Lichess popularity score; 0 when the source publishes none. */
  readonly popularity: number;
  /** Times the puzzle was played on the source; 0 when unknown. */
  readonly plays: number;
  /** Solver moves in the solution. */
  readonly moveCount: number;
  /** Chess.com's puzzle title; null for sources that publish none. */
  readonly title: string | null;
  /** Epoch ms the source published the puzzle; null when unknown. */
  readonly publishedAt: number | null;
  /** Image URL published with the puzzle; null when unknown. */
  readonly imageUrl: string | null;
  /** The source's page for the puzzle; null when unknown. */
  readonly sourceUrl: string | null;
}

/** Metadata Chess.com publishes alongside a daily or random puzzle. */
export interface ChessComPuzzleMeta {
  readonly title: string;
  /** Chess.com's page for the puzzle. */
  readonly url: string | null;
  /** Epoch ms Chess.com published the puzzle. */
  readonly publishTime: number | null;
  readonly imageUrl: string | null;
}

/** Response for the Chess.com daily and random puzzle endpoints. */
export interface ChessComPuzzleResponse {
  readonly puzzle: PuzzleView;
  readonly meta: ChessComPuzzleMeta;
}

/** One day in the local Chess.com daily-puzzle archive. */
export interface DailyPuzzleCalendarDay {
  /** UTC date, e.g. "2027-01-01". */
  readonly date: string;
  readonly title: string | null;
  /** True when the signed-in account solved this day's puzzle. */
  readonly completed: boolean;
}

/** Response for `GET /api/puzzles/daily/calendar`. */
export interface DailyPuzzleCalendarResponse {
  readonly days: readonly DailyPuzzleCalendarDay[];
}

export interface PuzzleQuery {
  /** Target rating; the server searches a ±200 window. */
  readonly rating?: number;
  /** A Lichess theme such as `mateIn2`, `fork`, or `endgame`. */
  readonly theme?: string;
}

/**
 * Puzzle training counters. Signed-in accounts keep them on the server so they
 * follow the account; a signed-out browser keeps them in `localStorage`.
 */
export interface PuzzleStats {
  readonly solved: number;
  readonly attempted: number;
  /** Consecutive clean solves; any miss resets it. */
  readonly streak: number;
  readonly bestStreak: number;
}

export const EMPTY_PUZZLE_STATS: PuzzleStats = {
  solved: 0,
  attempted: 0,
  streak: 0,
  bestStreak: 0
};

/** One checked move, as the counters see it. */
export interface PuzzleOutcome {
  /** The step the move was played at; 0 counts as a fresh attempt. */
  readonly step: number;
  readonly correct: boolean;
  readonly solved: boolean;
}

/**
 * Fold one checked move into the counters: the first move of an attempt counts
 * as an attempt, a wrong move breaks the streak, and a clean solve grows it.
 * Shared so the server counts a signed-in account the way a browser counts its
 * own.
 */
export function applyPuzzleOutcome(
  stats: Readonly<PuzzleStats>,
  outcome: Readonly<PuzzleOutcome>
): PuzzleStats {
  const attempted = stats.attempted + (outcome.step === 0 ? 1 : 0);
  if (!outcome.correct) {
    return { ...stats, attempted, streak: 0 };
  }
  if (!outcome.solved) {
    return { ...stats, attempted };
  }
  const streak = stats.streak + 1;
  return {
    ...stats,
    solved: stats.solved + 1,
    attempted,
    streak,
    bestStreak: Math.max(stats.bestStreak, streak)
  };
}

/** A signed-in account's puzzle rating. */
export interface PuzzleRating {
  readonly rating: number;
  /** Rated puzzles behind this rating (drives the provisional K-factor). */
  readonly games: number;
}

export interface PuzzleRatingUpdate extends PuzzleRating {
  readonly before: number;
  /** Signed gain/loss from the puzzle that was just rated. */
  readonly delta: number;
  /** The puzzle's own rating from the index. */
  readonly puzzleRating: number;
  /**
   * Fraction of the puzzle completed (1 = clean solve). A missed puzzle
   * scores however far the solver got, so partial progress softens the loss.
   * A hinted attempt halves this score.
   */
  readonly score: number;
  /** True when a hint was used before the attempt settled. */
  readonly hinted: boolean;
}

export interface PuzzleAttemptRequest {
  /** UCI move, e.g. `e2e4` or `e7e8q`. */
  readonly move: string;
  /**
   * Zero-based index of the solver move being attempted. Steps must be played in
   * order: the server only checks the position it has seen this solver reach.
   */
  readonly step: number;
}

/** A progressive nudge for the solver move at `step`. */
export interface PuzzleHint {
  readonly step: number;
  /** 1 names the piece to move and hints at the theme; 2 also names the destination. */
  readonly level: number;
  readonly text: string;
  /** Square holding the piece to move, for highlighting. */
  readonly from?: string;
  /** Destination square, revealed from level 2 on. */
  readonly to?: string;
  /** The puzzle's primary theme, a cue for what to look for. */
  readonly theme?: string;
}

export interface PuzzleHintRequest {
  /** Zero-based index of the solver move the hint is for. */
  readonly step: number;
}

export interface PuzzleHintResponse {
  readonly hint: PuzzleHint;
}

export interface PuzzleAttemptResult {
  readonly correct: boolean;
  readonly solved: boolean;
  /** Index of the next solver move (unchanged when the move was wrong). */
  readonly step: number;
  /** Position after the accepted move and the opponent's reply. */
  readonly fen: string;
  readonly lastMove: PuzzleMove | null;
  readonly message: string | null;
  /**
   * How this attempt moved the signed-in account's puzzle rating, or null when
   * the caller is anonymous, the puzzle did not finish (correct but not solved),
   * or the account already rated this puzzle.
   */
  readonly rating: PuzzleRatingUpdate | null;
  /**
   * The account's counters after this move, or null for anonymous play (the
   * browser then folds the move into its own `localStorage` counters).
   */
  readonly stats: PuzzleStats | null;
  /** True when a hint was used on this attempt, which halved its rating score. */
  readonly hinted: boolean;
}

/** Response for `GET /api/puzzles/rating`: null when signed out. */
export interface PuzzleRatingResponse {
  readonly rating: PuzzleRating | null;
}

/**
 * Response for the puzzle stats endpoints: null when signed out, or when a
 * signed-in account has no stored counters yet (the page then seeds them from
 * this browser's local ones).
 */
export interface PuzzleStatsResponse {
  readonly stats: PuzzleStats | null;
}

/** One settled puzzle attempt, as recorded in the attempt history. */
export interface PuzzleHistoryEntry {
  readonly id: number;
  readonly puzzleId: string;
  /** The puzzle's source rating; null for an unrated source puzzle. */
  readonly puzzleRating: number | null;
  readonly themes: readonly string[];
  readonly solved: boolean;
  /** Rating score of the attempt: 1 clean solve, a fraction for a miss, halved by hints. */
  readonly score: number;
  /** Solver moves completed (on a solve, the whole solution). */
  readonly steps: number;
  readonly hints: number;
  /** The rating change when this attempt settled an Elo update, else null. */
  readonly ratingDelta: number | null;
  readonly createdAt: number;
}

/** The fields a caller supplies; the store assigns the id and timestamp. */
export type PuzzleHistoryInput = Omit<PuzzleHistoryEntry, 'id' | 'createdAt'>;

/** Response for `GET /api/puzzles/history`: empty while signed out. */
export interface PuzzleHistoryResponse {
  readonly history: readonly PuzzleHistoryEntry[];
}
