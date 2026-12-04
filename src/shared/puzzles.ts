import type { Color } from './protocol.js';

/**
 * Lifecycle of the downloaded puzzle index. `importing` covers the pass that
 * streams the compressed Lichess CSV into SQLite, which is separate from the
 * byte download so the UI can report both phases honestly.
 */
export type PuzzlePhase = 'disabled' | 'idle' | 'downloading' | 'importing' | 'ready' | 'failed';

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
  readonly rating: number;
  readonly themes: readonly string[];
  readonly openingTags: readonly string[];
  readonly gameUrl: string | null;
  /** The opponent's setup move, so the board can highlight it. */
  readonly lastMove: PuzzleMove | null;
  readonly source: string;
}

export interface PuzzleQuery {
  /** Target rating; the server searches a ±200 window. */
  readonly rating?: number;
  /** A Lichess theme such as `mateIn2`, `fork`, or `endgame`. */
  readonly theme?: string;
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
   */
  readonly score: number;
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
}

/** Response for `GET /api/puzzles/rating`: null when signed out. */
export interface PuzzleRatingResponse {
  readonly rating: PuzzleRating | null;
}
