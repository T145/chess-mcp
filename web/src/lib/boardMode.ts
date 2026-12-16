import type { MoveRecord, MoveReview, PublicGame } from '../../../src/shared/protocol';
import { fenAtPly } from './gameView';
import { bestLineMoves, type VariationMove } from './review';

/**
 * What the board is showing:
 * - `game`   the live/final game position,
 * - `review` a selected move from the played game,
 * - `preview` a step through an engine continuation for a miss.
 *
 * Keeping this in one union lets the board view, navigation, overlay, arrows,
 * and material all derive from the same state instead of separate flags.
 */
export interface GameMode {
  readonly kind: 'game';
}

export interface ReviewMode {
  readonly kind: 'review';
  /** 1-based ply of the played move being reviewed. */
  readonly ply: number;
}

export interface PreviewMode {
  readonly kind: 'preview';
  readonly miss: MoveReview;
  /** Engine continuation starting from the position before the miss. */
  readonly line: readonly VariationMove[];
  /** 1-based step in `line`. */
  readonly step: number;
}

export type BoardMode = GameMode | ReviewMode | PreviewMode;

export const GAME_MODE: GameMode = { kind: 'game' };

export function reviewMode(ply: number): ReviewMode {
  return { kind: 'review', ply };
}

/** A valid preview mode, or null when the step falls outside the line. */
export function createPreviewMode(
  miss: MoveReview,
  line: readonly VariationMove[],
  step: number
): PreviewMode | null {
  return line[step - 1] ? { kind: 'preview', miss, line, step } : null;
}

/** The engine line for a miss, starting from the position before it was played. */
export function buildPreviewLine(game: PublicGame, miss: MoveReview): VariationMove[] {
  return bestLineMoves(fenAtPly(game, miss.ply - 1), miss.pv);
}

export interface BoardView {
  readonly kind: BoardMode['kind'];
  readonly fen: string;
  readonly moves: readonly MoveRecord[];
  readonly lastMove: MoveRecord | null;
}

/** A variation move in the same record shape the board highlights. */
export function variationMoveRecord(move: VariationMove): MoveRecord {
  const base: MoveRecord = { san: move.san, from: move.from, to: move.to, color: move.color };
  return move.promotion ? { ...base, promotion: move.promotion } : base;
}

/** Resolve a mode to the concrete position, history, and last-move highlight. */
export function resolveBoardView(game: PublicGame, mode: BoardMode): BoardView {
  if (mode.kind === 'game') {
    return { kind: 'game', fen: game.fen, moves: game.moves, lastMove: game.lastMove };
  }

  if (mode.kind === 'review') {
    return {
      kind: 'review',
      fen: fenAtPly(game, mode.ply),
      moves: game.moves.slice(0, mode.ply),
      lastMove: mode.ply > 0 ? (game.moves[mode.ply - 1] ?? null) : null
    };
  }

  const active = mode.line[mode.step - 1];
  if (!active) return resolveBoardView(game, reviewMode(mode.miss.ply));
  const previewMoves = mode.line.slice(0, mode.step).map((move) => variationMoveRecord(move));
  return {
    kind: 'preview',
    fen: active.fen,
    moves: [...game.moves.slice(0, mode.miss.ply - 1), ...previewMoves],
    lastMove: variationMoveRecord(active)
  };
}
