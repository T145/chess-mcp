import { Chess, SQUARES } from 'chess.js';
import type { PieceSymbol, Square } from 'chess.js';

import {
  MATE_CP,
  accuracyFromWinDrop,
  isWinningMate,
  mateScore,
  winProbability
} from '../shared/eval.js';
import { materialOffer } from '../shared/exchange.js';
import {
  MATERIAL_VALUES,
  materialBalance,
  pieceCounts,
  type MaterialPiece
} from '../shared/material.js';
import { bookForFens, deepestOpening, type OpeningBook } from '../shared/openings.js';
import {
  type Color,
  type GameStatus,
  type MoveQuality,
  type MoveRecord,
  type MoveReview,
  type ReviewSummary
} from '../shared/protocol.js';
import type { PositionEval, RawEngineLine } from './analysis.js';

interface ReviewInput {
  readonly gameId: string;
  readonly initialFen: string;
  readonly moves: readonly MoveRecord[];
  /** FEN before each move, plus the final position (length moves.length + 1). */
  readonly fens: readonly string[];
  /** One engine result per FEN. */
  readonly analyses: readonly PositionEval[];
  readonly finalStatus: GameStatus;
  readonly engineName: string;
  readonly depth: number;
  readonly durationMs: number;
  /** Opening book used to label theory moves; null/absent disables book labels. */
  readonly book?: OpeningBook | null;
  /** Identity of that book, recorded on the review so stale labels can be refreshed. */
  readonly bookKey?: string | null;
  readonly now?: number;
}

/**
 * Version of the review computation. Stored on every review so a stale cache
 * (for example, one produced before the sacrifice check was fixed or before
 * mate scores carried their distance) is re-analysed instead of being shown
 * with superseded data.
 */
export const REVIEW_CLASSIFIER_VERSION = 6;

export const REVIEW_THRESHOLDS = {
  /** Win-probability drop thresholds, in percentage points. */
  excellent: 2,
  good: 5,
  inaccuracy: 10,
  mistake: 20,
  /** Only-move gap that upgrades the engine's top move to "great". */
  greatGap: 10,
  /** Win-probability slack that still counts as "nearly best" for brilliant. */
  brilliantBestSlack: 2,
  /** Net material (in pawns) sacrificed, at least an exchange and piece-bearing. */
  brilliantSacrifice: 2,
  /** Plies of the engine's reply line inspected for the material deficit. */
  brilliantSacrificePlies: 8,
  /** The mover must not be in a bad position after a brilliant sacrifice. */
  brilliantWinFloor: 55,
  /** A move is not brilliant when the mover was already completely winning. */
  brilliantWinCeiling: 90,
  /** Distinct captures the opponent needs on the offered material to be ingenious. */
  ingeniousWays: 2,
  /** Material (in pawns) that has to be on offer for an ingenious move: a piece. */
  ingeniousMaterial: 3,
  /** A missed win: the mover was winning and stays clearly better afterwards. */
  missWinFloor: 80,
  missKeepFloor: 60,
  missDrop: 10,
  /** A "quick" mate is mate in at most this many plies (mate in 1 or 2 moves). */
  missQuickMatePlies: 3,
  /** Extra plies that turn a still-forced quick mate into a miss. */
  missMateDelay: 3
} as const;

export function emptyCounts(): Record<MoveQuality, number> {
  return {
    book: 0,
    ingenious: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
    forced: 0
  };
}

function turnOf(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

function lineAt(analysis: PositionEval | undefined, multipv: number): RawEngineLine | undefined {
  if (!analysis) return undefined;
  return analysis.lines.find((line) => line.multipv === multipv);
}

/**
 * Convert a side-to-move engine score to White's point of view. The sign of a
 * mate score matters: positive means the side to move mates, negative means it
 * is being mated.
 */
export function lineCpWhite(line: RawEngineLine, fen: string): number {
  const whiteToMove = turnOf(fen) === 'white';
  if (line.mate !== null) {
    // Positive mate scores mean the side to move delivers mate; negative ones
    // mean it is being mated. The distance is in moves for the mating side.
    const whiteMates = line.mate > 0 ? whiteToMove : !whiteToMove;
    return mateScore(Math.abs(line.mate), whiteMates);
  }
  return (whiteToMove ? 1 : -1) * (line.cp ?? 0);
}

function evalCpWhite(analysis: PositionEval | undefined, fen: string): number {
  const best = lineAt(analysis, 1) ?? analysis?.lines[0];
  return best ? lineCpWhite(best, fen) : 0;
}

/**
 * Plies until the mover delivers a forced mate, or null when there is no forced
 * mate for the mover. Stockfish reports positive mate scores for the side to
 * move and negative scores when that side is being mated, in moves rather than
 * plies (mate 1 is one ply, mate 2 is three plies, and so on).
 */
function matePliesForMover(
  line: RawEngineLine | undefined,
  fen: string,
  mover: Color
): number | null {
  if (!line || line.mate === null) return null;
  const sideToMove = turnOf(fen);
  const mateForMover = sideToMove === mover ? line.mate : -line.mate;
  if (mateForMover <= 0) return null;
  return 2 * mateForMover - (sideToMove === mover ? 1 : 0);
}

function playedUci(move: Readonly<MoveRecord>): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

/** The move at `index` plus the positions either side of it, or null off the end. */
interface MoveFrames {
  readonly move: MoveRecord;
  readonly beforeFen: string;
  readonly afterFen: string;
}

function moveFrames(input: ReviewInput, index: number): MoveFrames | null {
  const move = input.moves[index];
  const beforeFen = input.fens[index];
  const afterFen = input.fens[index + 1];
  if (!move || !beforeFen || !afterFen) return null;
  return { move, beforeFen, afterFen };
}

/**
 * True when the move captures on the square the opponent just captured on
 * (`6...Qxd7` after `6.Nxd7`). A recapture is the obvious reply, so the
 * only-move gap it produces must not promote it to "great".
 */
function isRecapture(input: ReviewInput, index: number): boolean {
  const frames = moveFrames(input, index);
  const previous = input.moves[index - 1];
  if (!frames || !previous) return false;
  return (
    previous.san.includes('x') && frames.move.to === previous.to && frames.move.san.includes('x')
  );
}

const SQUARE_SET = new Set<string>(SQUARES);

function isSquare(value: string): value is Square {
  return SQUARE_SET.has(value);
}

function promotionFromUci(value: string | undefined): PieceSymbol | undefined {
  const piece = value?.toLowerCase();
  if (piece === 'q' || piece === 'r' || piece === 'b' || piece === 'n') return piece;
  return undefined;
}

function moveFromUci(chess: Readonly<Chess>, uci: string): ReturnType<Chess['move']> | null {
  const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/iu.exec(uci);
  const from = match?.[1];
  const to = match?.[2];
  if (!from || !to || !isSquare(from) || !isSquare(to)) return null;
  try {
    return chess.move({ from, to, promotion: promotionFromUci(match[3]) });
  } catch {
    return null;
  }
}

/**
 * Piece types that make a sacrifice "a good piece sacrifice" rather than a
 * gambited pawn. Chess.com's rule is rating-relative; this app has no rating for
 * most seats, so it always requires at least an exchange.
 */
const NON_PAWN_PIECES = ['q', 'r', 'b', 'n'] as const;

/** Point value of a piece; the king is listed by chess.js but never changes hands. */
function piecePoints(piece: PieceSymbol): number {
  return piece === 'k' ? 0 : MATERIAL_VALUES[piece];
}

/** Adjust a mutable per-type count, ignoring kings. */
function countPiece(
  counts: Record<MaterialPiece, number>,
  piece: PieceSymbol,
  delta: number
): void {
  if (piece === 'k') return;
  counts[piece] += delta;
}

/**
 * A "brilliant" move is the best (or nearly best) move and a sound piece
 * sacrifice. We approximate the sacrifice by following the engine's reply line
 * and tracking material as moves are replayed: the mover's material must fall by
 * at least an exchange, at least one non-pawn piece must be missing, and the drop
 * must survive the mover's next move. That last part is what separates a
 * sacrifice from a capture sequence that is immediately recaptured, and it stops
 * a merely loose pawn from counting.
 *
 * The walk is incremental (captures and promotions adjust a running total), so
 * no intermediate FENs are built or parsed.
 */
function isSacrifice(input: ReviewInput, index: number): boolean {
  const frames = moveFrames(input, index);
  if (!frames) return false;
  const { move, beforeFen, afterFen } = frames;

  const analysis = input.analyses[index + 1];
  const line = lineAt(analysis, 1) ?? analysis?.lines[0];
  const pv = line?.pv ?? [];
  if (pv.length === 0) return false;

  const mover = move.color === 'white' ? 'w' : 'b';
  const sign = move.color === 'white' ? 1 : -1;
  const before = sign * materialBalance(beforeFen);
  const beforePieces = pieceCounts(beforeFen, move.color);
  const pieces = { ...beforePieces };
  let lead = sign * materialBalance(afterFen);
  let previousDeficit = before - lead;

  const threshold = REVIEW_THRESHOLDS.brilliantSacrifice;
  const limit = Math.min(pv.length, REVIEW_THRESHOLDS.brilliantSacrificePlies);
  const chess = new Chess(afterFen);

  for (let ply = 0; ply < limit; ply += 1) {
    const uci = pv[ply];
    if (!uci) break;
    const played = moveFromUci(chess, uci);
    if (!played) break;

    const moverMoved = played.color === mover;
    if (played.captured) {
      const value = piecePoints(played.captured);
      lead += moverMoved ? value : -value;
      if (!moverMoved) countPiece(pieces, played.captured, -1);
    }
    if (played.promotion) {
      const gain = piecePoints(played.promotion) - MATERIAL_VALUES.p;
      lead += moverMoved ? gain : -gain;
      if (moverMoved) countPiece(pieces, played.promotion, 1);
    }

    // Require the deficit to survive the mover's next move: an immediate
    // recapture is a trade, not a sacrifice.
    const deficit = before - lead;
    if (
      deficit >= threshold &&
      previousDeficit >= threshold &&
      NON_PAWN_PIECES.some((piece) => pieces[piece] < beforePieces[piece])
    ) {
      return true;
    }
    previousDeficit = deficit;
  }

  // A line that ends on the capture itself (no reply to inspect) still counts.
  return (
    before - lead >= threshold &&
    NON_PAWN_PIECES.some((piece) => pieces[piece] < beforePieces[piece])
  );
}

/**
 * An "ingenious" move is the top tier of brilliant: the best (or nearly best)
 * move leaves the mover's material on offer in more than one way. Chess.com's
 * Brilliant badge only asks for a sound piece sacrifice; the most-Brilliant-move
 * survey looks for the moves where the opponent can take the offered material in
 * two, three, or more different ways and still be worse — the Frank Marshall
 * `Qg3` shape, or a knight that three pieces can capture on the same square.
 *
 * Exposure is measured statically with {@link materialOffer}, not from the
 * engine's reply line, so the label survives a sacrifice the engine wins back a
 * move later. The move also has to *create* the exposure: a piece that was
 * already hanging (escaping a fork, say) is not an offer. Finally, material the
 * move itself captured is discounted, so an equal recapture is a trade rather
 * than an ingenious sacrifice.
 */
function isIngenious(input: ReviewInput, index: number): boolean {
  const frames = moveFrames(input, index);
  if (!frames) return false;
  const { move, beforeFen, afterFen } = frames;

  const minimumLoss = REVIEW_THRESHOLDS.brilliantSacrifice;
  const after = materialOffer(afterFen, move.color, minimumLoss);
  if (after.ways < REVIEW_THRESHOLDS.ingeniousWays) return false;
  if (after.material < REVIEW_THRESHOLDS.ingeniousMaterial) return false;

  // Discount material the move just captured. An equal recapture (Nxc6 dxc6)
  // leaves a piece on offer but has not sacrificed anything: the gain and the
  // offer cancel out. A quiet sacrifice or a smaller capture that hangs a piece
  // still leaves a positive net offer.
  const sign = move.color === 'white' ? 1 : -1;
  const materialGained = sign * (materialBalance(afterFen) - materialBalance(beforeFen));
  if (after.material - materialGained < minimumLoss) return false;

  const before = materialOffer(beforeFen, move.color, minimumLoss);
  return after.ways > before.ways;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return round1(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/**
 * Turn a sequence of engine evaluations into the move labels, per-move accuracy,
 * side accuracy, and the white-POV evaluation graph used by the UI.
 */
export function buildReview(input: ReviewInput): ReviewSummary {
  const { fens, analyses, moves } = input;
  if (fens.length !== moves.length + 1 || analyses.length !== fens.length) {
    throw new Error('Review analysis does not match the game positions.');
  }

  const evalGraph = fens.map((fen, index) => {
    const last = index === fens.length - 1 && fens.length > 1;
    if (last && input.finalStatus.phase === 'checkmate') {
      return input.finalStatus.winner === 'white' ? MATE_CP : -MATE_CP;
    }
    if (last && (input.finalStatus.phase === 'draw' || input.finalStatus.phase === 'stalemate')) {
      return 0;
    }
    return evalCpWhite(analyses[index], fen);
  });

  const counts: Record<Color, Record<MoveQuality, number>> = {
    white: emptyCounts(),
    black: emptyCounts()
  };
  const accuracies: Record<Color, number[]> = { white: [], black: [] };
  const reviews: MoveReview[] = [];
  const bookPlies = input.book ? bookForFens(fens, input.book) : null;

  moves.forEach((move, index) => {
    const fen = fens[index] ?? input.initialFen;
    const analysis = analyses[index];
    const bestLine = lineAt(analysis, 1) ?? analysis?.lines[0];
    const secondLine = lineAt(analysis, 2);
    const bestMoveUci = analysis?.bestMoveUci ?? bestLine?.pv[0] ?? null;
    // One position instance serves both the forced-move check and the SAN of the
    // engine's choice, instead of parsing the FEN and replaying it twice.
    const position = new Chess(fen);
    const forced = position.moves().length <= 1;
    const recapture = isRecapture(input, index);
    const bestKey = bestMoveUci?.toLowerCase() ?? null;
    const isBest = bestKey !== null && playedUci(move).toLowerCase() === bestKey;
    const bestMoveSan = bestKey ? (moveFromUci(position, bestKey)?.san ?? null) : null;

    const beforeCp = evalGraph[index] ?? 0;
    const afterCp = evalGraph[index + 1] ?? beforeCp;
    const sign = move.color === 'white' ? 1 : -1;
    const beforeMover = sign * beforeCp;
    const afterMover = sign * afterCp;
    const cpLoss = Math.max(0, beforeMover - afterMover);
    const winBefore = winProbability(beforeMover);
    const winAfter = winProbability(afterMover);
    const winDrop = Math.max(0, winBefore - winAfter);
    const accuracy = accuracyFromWinDrop(winDrop);

    const gap =
      bestLine && secondLine
        ? winProbability(sign * lineCpWhite(bestLine, fen)) -
          winProbability(sign * lineCpWhite(secondLine, fen))
        : 0;

    const nearlyBest = isBest || winDrop <= REVIEW_THRESHOLDS.brilliantBestSlack;
    // Brilliant and ingenious share the same "sound and still winnable" frame;
    // only the sacrifice test differs.
    const sacrificeFrame =
      nearlyBest &&
      !forced &&
      winBefore <= REVIEW_THRESHOLDS.brilliantWinCeiling &&
      winAfter >= REVIEW_THRESHOLDS.brilliantWinFloor;
    const brilliant = sacrificeFrame && isSacrifice(input, index);
    const ingenious = sacrificeFrame && isIngenious(input, index);
    const missedMate = isWinningMate(beforeMover) && !isWinningMate(afterMover);

    const afterLine = lineAt(analyses[index + 1], 1) ?? analyses[index + 1]?.lines[0];
    const mateBeforePlies = matePliesForMover(bestLine, fen, move.color);
    // A final mating move has no search result for the resulting position.
    const afterCheckmate =
      index + 1 === fens.length - 1 &&
      input.finalStatus.phase === 'checkmate' &&
      input.finalStatus.winner === move.color;
    const mateAfterPlies = afterCheckmate
      ? 0
      : matePliesForMover(afterLine, fens[index + 1] ?? fen, move.color);

    // A miss keeps the mover clearly better: a forced mate was lost or a quick
    // mate was significantly delayed, or a winning advantage slipped without
    // becoming a throw-away blunder.
    const missedForcedMate =
      !isBest &&
      mateBeforePlies !== null &&
      mateAfterPlies === null &&
      winAfter >= REVIEW_THRESHOLDS.missKeepFloor;
    const delayedQuickMate =
      !isBest &&
      mateBeforePlies !== null &&
      mateBeforePlies <= REVIEW_THRESHOLDS.missQuickMatePlies &&
      mateAfterPlies !== null &&
      mateAfterPlies - mateBeforePlies >= REVIEW_THRESHOLDS.missMateDelay &&
      winAfter >= REVIEW_THRESHOLDS.missKeepFloor;
    const missedWinningAdvantage =
      !isBest &&
      mateBeforePlies === null &&
      winBefore >= REVIEW_THRESHOLDS.missWinFloor &&
      winAfter >= REVIEW_THRESHOLDS.missKeepFloor &&
      winDrop >= REVIEW_THRESHOLDS.missDrop;
    const miss = missedForcedMate || delayedQuickMate || missedWinningAdvantage;

    let quality: MoveQuality;
    if (forced) quality = 'forced';
    else if (miss) quality = 'miss';
    else if (!isBest && missedMate) quality = afterMover <= 0 ? 'blunder' : 'mistake';
    else if (ingenious) quality = 'ingenious';
    else if (brilliant) quality = 'brilliant';
    // Only-move detection: the best move is "great" when the second line is
    // well behind — except for recaptures, which are obvious and stay "best".
    else if (isBest && gap >= REVIEW_THRESHOLDS.greatGap && !recapture) quality = 'great';
    else if (isBest) quality = 'best';
    else if (winDrop < REVIEW_THRESHOLDS.excellent) quality = 'excellent';
    else if (winDrop < REVIEW_THRESHOLDS.good) quality = 'good';
    else if (winDrop < REVIEW_THRESHOLDS.inaccuracy) quality = 'inaccuracy';
    else if (winDrop < REVIEW_THRESHOLDS.mistake) quality = 'mistake';
    else quality = 'blunder';

    // Book moves keep the engine's verdict in `baseQuality` so the label can be
    // recomputed later (a new dataset, or a dataset that was unavailable).
    let baseQuality: MoveQuality | undefined;
    if (bookPlies?.[index]?.book && quality !== 'forced') {
      baseQuality = quality;
      quality = 'book';
    }

    counts[move.color][quality] += 1;
    accuracies[move.color].push(accuracy);

    reviews.push({
      ply: index + 1,
      color: move.color,
      san: move.san,
      uci: playedUci(move),
      quality,
      evalBeforeCp: beforeCp,
      evalAfterCp: afterCp,
      cpLoss,
      winBefore: round1(winBefore),
      winAfter: round1(winAfter),
      accuracy: round1(accuracy),
      bestMoveUci,
      bestMoveSan,
      pv: bestLine?.pv ?? [],
      depth: bestLine?.depth ?? analysis?.depth ?? 0,
      opening: bookPlies?.[index]?.opening ?? null,
      ...(baseQuality ? { baseQuality } : {})
    });
  });

  return {
    version: 1,
    classifier: REVIEW_CLASSIFIER_VERSION,
    gameId: input.gameId,
    moveCount: moves.length,
    engineName: input.engineName,
    depth: input.depth,
    createdAt: input.now ?? Date.now(),
    durationMs: input.durationMs,
    accuracy: {
      white: average(accuracies.white),
      black: average(accuracies.black)
    },
    counts,
    evalGraph,
    moves: reviews,
    opening: bookPlies ? deepestOpening(bookPlies) : null,
    book: input.bookKey ?? null
  };
}
