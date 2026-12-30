import { Chess, type Move } from 'chess.js';

import { flipTurn, seeExchange } from '../../../src/shared/exchange';
import { MATERIAL_VALUES } from '../../../src/shared/material';
import type { MoveQuality, ReviewSummary } from '../../../src/shared/protocol';
import { bestMoveArrow } from './review';

/**
 * The review arrows a played move earns, computed from the position itself:
 * the engine's correction (or a better move that was available), the moves the
 * played move enabled, and the forks it set up.
 */

/** How an arrow is coloured, which tells the reader why it is drawn. */
export type ArrowTone = 'best' | 'book' | 'enabled' | 'fork';

export interface BoardArrow {
  readonly from: string;
  readonly to: string;
  readonly tone: ArrowTone;
  /** Move quality whose icon sits in the arrowhead (the best-move hint). */
  readonly badge?: MoveQuality;
}

interface SquareMove {
  readonly from: string;
  readonly to: string;
}

const SQUARE_NAME = /^[a-h][1-8]$/u;
/** The only pieces whose first legal move marks an unlock worth pointing at. */
const DEVELOPMENT_PIECES: ReadonlySet<string> = new Set(['b', 'n']);
/** Strong moves that can still have left a better sibling worth showing. */
const STRONG_MOVE_QUALITIES: ReadonlySet<MoveQuality> = new Set(['best', 'great', 'excellent']);
/** Families are capped so the board stays readable on busy positions. */
const MAX_ENABLED_ARROWS = 3;
const MAX_FORK_ARROWS = 4;

function parseSquares(uci: string): SquareMove | null {
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  if (!SQUARE_NAME.test(from) || !SQUARE_NAME.test(to)) return null;
  return { from, to };
}

/** The position with `turn` to move; flipping drops the stale en passant square. */
function positionFor(fen: string, turn: 'w' | 'b'): Chess {
  const active = fen.split(' ')[1];
  return new Chess(active === turn ? fen : flipTurn(fen));
}

function pieceValue(piece: string | undefined): number {
  if (piece === 'q' || piece === 'r' || piece === 'b' || piece === 'n' || piece === 'p') {
    return MATERIAL_VALUES[piece];
  }
  return 0;
}

function moveKey(move: Readonly<{ from: string; to: string; promotion?: string }>): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

function isCastle(move: Readonly<Move>): boolean {
  if (move.piece !== 'k') return false;
  const fromFile = (move.from.codePointAt(0) ?? 97) - 97;
  const toFile = (move.to.codePointAt(0) ?? 97) - 97;
  return Math.abs(fromFile - toFile) === 2;
}

/**
 * The engine's next move for the side that just moved, when the played move was
 * the engine's pick. The PV alternates from the mover's side: index 0 is the
 * mover, 1 the opponent, 2 the mover again.
 */
function plannedMove(
  pv: readonly string[],
  playedUci: string,
  fromSquares: ReadonlySet<string>
): SquareMove | null {
  if (pv.length < 3) return null;
  if ((pv[0] ?? '').slice(0, 4) !== playedUci.slice(0, 4)) return null;
  for (let index = 2; index < pv.length; index += 2) {
    const move = parseSquares(pv[index] ?? '');
    if (move && fromSquares.has(move.from)) return move;
  }
  return null;
}

/**
 * How good a destination is for a newly unblocked piece: null when the piece
 * would simply be lost there, otherwise central squares over the rim, with a
 * bonus for a capture.
 */
function developmentScore(position: Readonly<Chess>, move: Readonly<Move>): number | null {
  const probe = new Chess(position.fen());
  probe.move({ from: move.from, to: move.to, promotion: move.promotion });
  const risk = seeExchange(probe, move.to);
  if (risk > 0) return null;
  const file = (move.to.codePointAt(0) ?? 97) - 97;
  const rank = Number(move.to[1]) - 1;
  const central = -(Math.abs(file - 3.5) + Math.abs(rank - 3.5));
  return central + pieceValue(move.captured) * 2;
}

function developmentSquare(
  moves: readonly Readonly<Move>[],
  moverPosition: Readonly<Chess>,
  pv: readonly string[],
  playedUci: string
): string | null {
  const planned = plannedMove(pv, playedUci, new Set(moves.map((move) => move.from)));
  if (planned && moves.some((move) => move.to === planned.to)) return planned.to;

  let best: { to: string; score: number } | null = null;
  for (const move of moves) {
    const score = developmentScore(moverPosition, move);
    if (score === null) continue;
    if (!best || score > best.score) best = { to: move.to, score };
  }
  return best?.to ?? null;
}

/**
 * The positions either side of a played move when their legal moves can be
 * compared fairly. A side in check only has evasions (so its "before" moves say
 * nothing about what a move enabled), and a move that leaves the opponent in
 * check cannot be followed by "another turn" — the opponent has to answer the
 * check before the mover moves again.
 */
function comparablePositions(
  beforeFen: string,
  afterFen: string
): { readonly before: Chess; readonly after: Chess } | null {
  const before = new Chess(beforeFen);
  const after = new Chess(afterFen);
  if (before.inCheck() || after.inCheck() || after.isGameOver()) return null;
  return { before, after };
}

/**
 * Arrows for the moves the played move switched on for the mover: castling the
 * move freed, and a blocked bishop or knight that can now develop.
 *
 * The before/after legal-move diff keeps it honest: a move that changes nothing
 * draws nothing. Only minors that had no legal move at all are pointed at, so a
 * rook gaining a square when a knight departs stays quiet, and the piece that
 * just moved is never pointed at itself.
 */
export function enabledMoveArrows(
  beforeFen: string,
  afterFen: string,
  playedUci: string,
  pv: readonly string[] = []
): BoardArrow[] {
  try {
    const positions = comparablePositions(beforeFen, afterFen);
    if (!positions) return [];
    const { before } = positions;
    const mover = before.turn();
    const played = parseSquares(playedUci);
    const moverAfter = positionFor(afterFen, mover);
    const legalBefore = before.moves({ verbose: true });
    const legalAfter = moverAfter.moves({ verbose: true });
    const wasLegal = new Set(legalBefore.map((move) => moveKey(move)));

    const movableBefore = new Set(legalBefore.map((move) => move.from));
    const blockedBefore = new Set<string>();
    for (const row of before.board()) {
      for (const entry of row) {
        if (!entry || entry.color !== mover || !DEVELOPMENT_PIECES.has(entry.type)) continue;
        if (!movableBefore.has(entry.square)) blockedBefore.add(entry.square);
      }
    }

    const castles: BoardArrow[] = [];
    const developed = new Map<string, Move[]>();
    for (const move of legalAfter) {
      if (wasLegal.has(moveKey(move))) continue;
      if (isCastle(move)) {
        castles.push({ from: move.from, to: move.to, tone: 'enabled' });
        continue;
      }
      if (!blockedBefore.has(move.from) || move.from === played?.to) continue;
      const list = developed.get(move.from) ?? [];
      list.push(move);
      developed.set(move.from, list);
    }

    const unlocks: BoardArrow[] = [];
    const sources = [...developed.entries()].toSorted(([a], [b]) => a.localeCompare(b));
    for (const [from, moves] of sources) {
      const to = developmentSquare(moves, moverAfter, pv, playedUci);
      if (to) unlocks.push({ from, to, tone: 'enabled' });
    }
    return [...castles, ...unlocks].slice(0, MAX_ENABLED_ARROWS);
  } catch {
    return [];
  }
}

function centerDistance(square: string): number {
  const file = (square.codePointAt(0) ?? 97) - 97;
  const rank = Number(square[1]) - 1;
  return Math.abs(file - 3.5) + Math.abs(rank - 3.5);
}

/** Legal captures in `position`, optionally narrowed to one origin or destination square. */
function captureMoves(
  position: Readonly<Chess>,
  filter: Readonly<{ from?: string; to?: string }> = {}
): Move[] {
  return position.moves({ verbose: true }).filter((move) => {
    if (move.captured === undefined) return false;
    if (filter.from !== undefined && move.from !== filter.from) return false;
    if (filter.to !== undefined && move.to !== filter.to) return false;
    return true;
  });
}

/** True when the side to move can win material by capturing on `square`. */
function winsCaptureOn(position: Readonly<Chess>, square: string): boolean {
  for (const move of captureMoves(position, { to: square })) {
    const victim = pieceValue(move.captured);
    const probe = new Chess(position.fen());
    probe.move({ from: move.from, to: move.to, promotion: move.promotion });
    if (victim - seeExchange(probe, move.to) > 0) return true;
  }
  return false;
}

interface ForkContext {
  readonly moverAfter: Chess;
  readonly played: SquareMove;
  /** Squares the moved piece newly attacks, most central first. */
  readonly targets: readonly string[];
}

/**
 * Setup for the fork illustration. Returns null when the move's attacks cannot
 * be compared fairly (check, a finished game) or when the moved piece can
 * simply be captured: the opponent is to move in the real after-position, so
 * their capture ends the story before the fork matters.
 */
function forkContext(beforeFen: string, afterFen: string, playedUci: string): ForkContext | null {
  const positions = comparablePositions(beforeFen, afterFen);
  if (!positions) return null;
  const mover = positions.before.turn();
  const played = parseSquares(playedUci);
  if (!played) return null;
  if (winsCaptureOn(positions.after, played.to)) return null;
  const moverAfter = positionFor(afterFen, mover);

  const attackedBefore = new Set(
    captureMoves(positions.before, { from: played.from }).map((move) => move.to)
  );
  const targets = [
    ...new Set(
      captureMoves(moverAfter, { from: played.to })
        .map((move) => move.to)
        .filter((to) => !attackedBefore.has(to))
    )
  ].toSorted((a, b) => centerDistance(a) - centerDistance(b) || a.localeCompare(b));
  return { moverAfter, played, targets };
}

/**
 * Yellow, unnumbered arrows illustrating a fork: when the moved piece newly
 * attacks two or more pieces, an arrow runs from it to each attacked piece. A
 * forked piece nobody defends still gets its arrow, so a fork on loose pieces
 * stays visible.
 */
export function forkArrows(beforeFen: string, afterFen: string, playedUci: string): BoardArrow[] {
  try {
    const context = forkContext(beforeFen, afterFen, playedUci);
    if (!context || context.targets.length < 2) return [];
    return context.targets
      .slice(0, MAX_FORK_ARROWS)
      .map((to) => ({ from: context.played.to, to, tone: 'fork' }));
  } catch {
    return [];
  }
}

/**
 * The engine's preferred move as the green arrow carrying the best badge's
 * icon: bad moves get the correction, and a strong move that still left a
 * better one gets that alternative. A played engine choice has nothing to point
 * at.
 */
export function bestMoveHint(
  review: Readonly<ReviewSummary> | null,
  ply: number | null
): BoardArrow | null {
  const correction = bestMoveArrow(review, ply);
  if (correction) {
    return { from: correction.from, to: correction.to, tone: 'best', badge: 'best' };
  }
  if (!review || ply === null || ply < 1) return null;
  const move = review.moves[ply - 1];
  if (!move || !STRONG_MOVE_QUALITIES.has(move.quality)) return null;
  if (move.bestMoveUci === null || move.bestMoveUci === move.uci) return null;
  const squares = parseSquares(move.bestMoveUci);
  if (!squares) return null;
  return { from: squares.from, to: squares.to, tone: 'best', badge: 'best' };
}

export interface ReviewArrowInput {
  readonly review: Readonly<ReviewSummary>;
  /** 1-based ply of the played move being reviewed. */
  readonly ply: number;
  readonly beforeFen: string;
  readonly afterFen: string;
  /** Theory continuation the dataset prefers; it replaces the engine arrow. */
  readonly bookMove?: SquareMove | null;
}

/**
 * Every arrow the review draws for one played move: the engine's best-move
 * hint, the forks it set up, and the moves it enabled. Two arrows over the same
 * squares would stack their heads, so the first (strongest) arrow for a from/to
 * pair wins.
 */
export function reviewArrows(input: Readonly<ReviewArrowInput>): BoardArrow[] {
  const { review, ply, beforeFen, afterFen, bookMove = null } = input;
  const move = ply >= 1 ? review.moves[ply - 1] : undefined;
  if (!move) return [];

  const arrows: BoardArrow[] = [];
  if (bookMove) {
    arrows.push({ from: bookMove.from, to: bookMove.to, tone: 'book' });
  } else {
    const hint = bestMoveHint(review, ply);
    if (hint) arrows.push(hint);
  }

  const seen = new Set<string>();
  return [
    ...arrows,
    ...forkArrows(beforeFen, afterFen, move.uci),
    ...enabledMoveArrows(beforeFen, afterFen, move.uci, move.pv)
  ].filter((arrow) => {
    const key = `${arrow.from}${arrow.to}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
