import type { Color } from './protocol.js';

/** A named opening as the explorer reports it. */
export interface ExplorerOpening {
  readonly eco: string;
  readonly name: string;
}

/** One continuation from the explored position, with W/D/L counts and percentages. */
export interface ExplorerMove {
  readonly uci: string;
  readonly san: string;
  readonly games: number;
  readonly white: number;
  readonly draws: number;
  readonly black: number;
  /** One-decimal percentage of games White won. */
  readonly whitePct: number;
  readonly drawPct: number;
  readonly blackPct: number;
  /** Mean rating of the players, or null when none was published. */
  readonly averageRating: number | null;
}

/** One notable game that reached the position through `uci`. */
export interface ExplorerGame {
  readonly id: string;
  readonly uci: string;
  readonly whiteName: string;
  readonly whiteRating: number | null;
  readonly blackName: string;
  readonly blackRating: number | null;
  readonly winner: Color | null;
  readonly year: number | null;
  readonly month: string | null;
}

/** Where the statistics came from: the Lichess masters database or saved games. */
export type ExplorerSource = 'masters' | 'local';

/** Statistics for one position: the aggregate record and every continuation. */
export interface ExplorerPosition {
  readonly fen: string;
  readonly source: ExplorerSource;
  readonly opening: ExplorerOpening | null;
  readonly totalGames: number;
  readonly moves: readonly ExplorerMove[];
  readonly topGames: readonly ExplorerGame[];
}

/** `GET /api/explorer`: the remote master database and the local game archive. */
export interface ExplorerResponse {
  readonly masters: ExplorerPosition | null;
  readonly local: ExplorerPosition;
  readonly error: string | null;
}

/** Percentage of `part` in `total`, rounded to one decimal place. */
export function explorerPct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

/** Put a move's raw W/D/L counts into the shared shape with computed percentages. */
export function explorerMove(
  move: Readonly<Omit<ExplorerMove, 'games' | 'whitePct' | 'drawPct' | 'blackPct'>>
): ExplorerMove {
  const games = move.white + move.draws + move.black;
  return {
    uci: move.uci,
    san: move.san,
    games,
    white: move.white,
    draws: move.draws,
    black: move.black,
    whitePct: explorerPct(move.white, games),
    drawPct: explorerPct(move.draws, games),
    blackPct: explorerPct(move.black, games),
    averageRating: move.averageRating
  };
}
