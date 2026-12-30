import { Chess, SQUARES } from 'chess.js';
import type { PieceSymbol, Square } from 'chess.js';

import {
  MATE_CP,
  accuracyFromWinDrop,
  isWinningMate,
  mateScore,
  winProbability
} from '../shared/eval.js';
import { materialOffer, seeExchange } from '../shared/exchange.js';
import { MATERIAL_VALUES, materialBalance } from '../shared/material.js';
import { bookForFens, deepestOpening, type OpeningBook } from '../shared/openings.js';
import { forkedSquares, positionFor, threatensMate } from '../shared/tactics.js';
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
  /**
   * Rating-conditioned reads of each move, from Maia when the server has it.
   * Absent entries fall back to the engine's own numbers, so the classifier
   * works the same with and without a human model.
   */
  readonly human?: readonly (HumanRead | null)[] | null;
  readonly now?: number;
}

/** What Maia says about one move, played at the ratings the game was played at. */
export interface HumanRead {
  /** Win probability for the mover before the move, 0-100. */
  readonly winBefore: number;
  /** Win probability for the mover after the move, 0-100. */
  readonly winAfter: number;
  /** Probability that a player of the mover's rating plays this move, 0-1. */
  readonly played: number;
}

/**
 * Version of the review computation. Stored on every review so a stale cache
 * (for example, one produced before the sacrifice check was fixed or before
 * mate scores carried their distance) is re-analysed instead of being shown
 * with superseded data.
 */
export const REVIEW_CLASSIFIER_VERSION = 10;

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
  /** Material (in pawns) a sacrificed piece has to give up: an exchange. */
  brilliantSacrifice: 2,
  /** The mover must not be in a bad position after a brilliant sacrifice. */
  brilliantWinFloor: 55,
  /** A move is not brilliant when the mover was already completely winning. */
  brilliantWinCeiling: 90,
  /** Distinct captures the opponent needs on the offered material to be ingenious. */
  ingeniousWays: 2,
  /** Material (in pawns) that has to be on offer for an ingenious move: a piece. */
  ingeniousMaterial: 3,
  /** Pieces whose capture a fork has to win at once to be a fork: two. */
  trickyForkTargets: 2,
  /** Material a fork paired with a check still has to win: a piece. */
  trickyCheckForkMaterial: 3,
  /** How often a player of the mover's rating may play a move and still call it rare. */
  trickyRareMove: 0.15,
  /** Tricky reads a position that is still being fought over, top and bottom. */
  trickyWinCeiling: 90,
  trickyWinFloor: 10,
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
    tricky: 0,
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

/** A move that walks a piece back towards its own side of the board. */
function isRetreat(move: Readonly<MoveRecord>): boolean {
  if (move.san.includes('x')) return false;
  const fromRank = Number(move.from[1]);
  const toRank = Number(move.to[1]);
  return move.color === 'white' ? toRank < fromRank : toRank > fromRank;
}

/** Castling: the most ordinary move on the board, so never a hard spot. */
function isCastle(move: Readonly<MoveRecord>): boolean {
  return move.san === 'O-O' || move.san === 'O-O-O';
}

/** Which offensive shapes a move has, for the "same kind of threat" test. */
interface TacticalThreat {
  readonly fork: boolean;
  readonly mateThreat: boolean;
  readonly sacrifice: boolean;
}

/** One arrow on the review board: the square a threat lands on, and what it wins. */
export interface ThreatArrow {
  readonly from: string;
  readonly to: string;
}

/** A square a fork wins material on, and how much material that is. */
interface ForkGain {
  readonly square: Square;
  readonly gain: number;
}

/** The pieces a fork wins material on. */
function forkGains(afterFen: string, color: Color, targets: readonly string[]): ForkGain[] {
  const board = positionFor(afterFen, color === 'white' ? 'w' : 'b');
  const gains: ForkGain[] = [];
  for (const target of targets) {
    if (!isSquare(target)) continue;
    const gain = seeExchange(board, target);
    if (gain > 0) gains.push({ square: target, gain });
  }
  return gains;
}

/**
 * True when a fork is a threat rather than a nuisance: the moved piece has to
 * be able to win material on two of the pieces it attacks, because the point of
 * a fork is that the opponent can only save one. Attacking one loose knight
 * next to a defended pawn is an attack, not a fork.
 *
 * A check counts as the second target: the opponent has to answer it, so one
 * hanging piece is enough — in a recent game 9...Rc8 threatened ...Qa5+, check
 * to the king with the b5 bishop hanging. What that branch wins still has to be
 * a piece rather than a pawn, or every check that touches a loose pawn would
 * read as a fork.
 */
function forkWinsMaterial(afterFen: string, color: Color, targets: readonly string[]): boolean {
  const gains = forkGains(afterFen, color, targets);
  if (gains.length >= REVIEW_THRESHOLDS.trickyForkTargets) return true;
  return (
    new Chess(afterFen).inCheck() &&
    gains.some((target) => target.gain >= REVIEW_THRESHOLDS.trickyCheckForkMaterial)
  );
}

/** The move whose shapes are being read. */
interface ThreatFrame {
  readonly color: Color;
  readonly beforeFen: string;
  readonly afterFen: string;
  readonly uci: string;
}

/** What a move threatens one move further on, when the opponent does nothing. */
interface FollowUpThreat {
  readonly fork: boolean;
  readonly mate: boolean;
  readonly arrows: readonly ThreatArrow[];
}

/**
 * The threat behind a move: with the opponent passing, does the mover have a
 * mate in one, or a check that wins material? Chess.com calls 9...Rc8 in a
 * recent game tricky because it threatens ...Qa5+, check to the king with the
 * b5 bishop hanging — a threat one move away rather than an immediate one. The
 * arrows run from the square that follow-up lands on, the way Chess.com draws
 * them: a5 to the king and to the bishop it forks.
 *
 * Only forcing follow-ups count: a fork the opponent can simply answer with a
 * quiet move is not a threat this label is meant to catch. A move that leaves
 * the opponent in check is left alone entirely: they have to answer the check,
 * not the follow-up.
 */
function followUpThreat(afterFen: string, color: Color): FollowUpThreat {
  const nothing: FollowUpThreat = { fork: false, mate: false, arrows: [] };
  if (new Chess(afterFen).inCheck()) return nothing;

  const board = positionFor(afterFen, color === 'white' ? 'w' : 'b');
  const startFen = board.fen();
  let fork = false;
  let arrows: readonly ThreatArrow[] = [];
  for (const move of board.moves({ verbose: true })) {
    const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
    board.move({ from: move.from, to: move.to, promotion: move.promotion });
    const mate = board.isCheckmate();
    const check = mate || board.inCheck();
    const childFen = board.fen();
    board.undo();
    if (!check) continue;

    if (mate) return { fork, mate: true, arrows: [{ from: move.from, to: move.to }] };
    if (fork) continue;

    const gains = forkGains(childFen, color, forkedSquares(startFen, childFen, uci));
    const king = kingSquare(childFen, color === 'white' ? 'black' : 'white');
    const wins = gains
      .filter((target) => target.gain >= REVIEW_THRESHOLDS.trickyCheckForkMaterial)
      .map((target) => ({ from: move.to, to: target.square }));
    fork = wins.length > 0;
    if (fork) arrows = king === null ? wins : [{ from: move.to, to: king }, ...wins];
  }
  return { fork, mate: false, arrows };
}

/** The square of `color`'s king, for pointing a fork arrow at a check. */
function kingSquare(fen: string, color: Color): Square | null {
  for (const row of new Chess(fen).board()) {
    for (const entry of row) {
      if (entry && entry.type === 'k' && entry.color === (color === 'white' ? 'w' : 'b')) {
        return entry.square;
      }
    }
  }
  return null;
}

/**
 * True when the move gives up a piece: the piece it moved is newly left where
 * the opponent can win material by capturing it, and it is worth at least an
 * exchange more than the move itself took. Three rules keep it honest:
 *
 * - the offer has to be the moved piece's own. A move that leaves a *different*
 *   piece hanging — 37.Rf7+ uncovering the knight on c8, 36.g5 uncovering the
 *   queen — is a tactic, not a sacrifice;
 * - the capture discount separates a sacrifice from an equal trade (Bxe6
 *   followed by the recapture offers a bishop while taking a bishop);
 * - "newly" stops a position that was already hanging from making every quiet
 *   move a sacrifice.
 *
 * 11.Nxg6, a knight for a pawn, is a sacrifice; a king step beside a rook that
 * was already en prise is not. This is Chess.com's "good piece sacrifice", their
 * V2 definition of brilliant, and the sacrifice shape behind tricky.
 *
 * Chess.com is "more generous in defining a piece sacrifice for newer players";
 * both readings of that were measured and dropped — see the README.
 */
function offersPiece(
  beforeFen: string,
  afterFen: string,
  move: Readonly<{ color: Color; to: string }>
): boolean {
  const minimum = REVIEW_THRESHOLDS.brilliantSacrifice;
  const before = materialOffer(beforeFen, move.color, minimum);
  const after = materialOffer(afterFen, move.color, minimum);
  if (after.material < minimum) return false;

  const sign = move.color === 'white' ? 1 : -1;
  const gained = sign * (materialBalance(afterFen) - materialBalance(beforeFen));
  const offered = after.pieces.find((piece) => piece.square === move.to);
  if (offered === undefined || offered.piece === 'k') return false;
  if (MATERIAL_VALUES[offered.piece] - gained < minimum) return false;
  return !before.pieces.some((was) => was.square === offered.square && was.piece === offered.piece);
}

/** The squares from which the side to move can capture on `square`. */
function captureOrigins(fen: string, square: string): string[] {
  return new Chess(fen)
    .moves({ verbose: true })
    .filter((move) => move.captured !== undefined && move.to === square)
    .map((move) => move.from);
}

/** The mating move the mover threatens, as an arrow, or null when there is none. */
function mateInOne(afterFen: string, color: Color): ThreatArrow | null {
  if (!threatensMate(afterFen)) return null;
  const board = positionFor(afterFen, color === 'white' ? 'w' : 'b');
  for (const move of board.moves({ verbose: true })) {
    board.move({ from: move.from, to: move.to, promotion: move.promotion });
    const mate = board.isCheckmate();
    board.undo();
    if (mate) return { from: move.from, to: move.to };
  }
  return null;
}

/** The shapes one move has, and the arrows that explain them on the board. */
interface PlayedThreat extends TacticalThreat {
  readonly arrows: readonly ThreatArrow[];
}

const NO_THREAT: PlayedThreat = { fork: false, mateThreat: false, sacrifice: false, arrows: [] };

/**
 * Read a played move's threats. The first shape that fires owns the arrows, so
 * a fork points at the pieces it wins, a mate threat at the mating move, a
 * sacrifice at the piece on offer, and a quiet move at the check it sets up.
 */
function playedThreats(frame: Readonly<ThreatFrame>): PlayedThreat {
  const forked = forkedSquares(frame.beforeFen, frame.afterFen, frame.uci);
  const gains = forkGains(frame.afterFen, frame.color, forked);
  const landed = frame.uci.slice(2, 4);
  const king = kingSquare(frame.afterFen, frame.color === 'white' ? 'black' : 'white');
  const arrowsFrom = (targets: readonly ForkGain[]): ThreatArrow[] =>
    targets.map((target) => ({ from: landed, to: target.square }));

  if (gains.length >= REVIEW_THRESHOLDS.trickyForkTargets) {
    return { fork: true, mateThreat: false, sacrifice: false, arrows: arrowsFrom(gains) };
  }
  const checked = new Chess(frame.afterFen).inCheck()
    ? gains.filter((target) => target.gain >= REVIEW_THRESHOLDS.trickyCheckForkMaterial)
    : [];
  if (checked.length > 0) {
    const forks = arrowsFrom(checked);
    return {
      fork: true,
      mateThreat: false,
      sacrifice: false,
      arrows: king === null ? forks : [{ from: landed, to: king }, ...forks]
    };
  }

  const mateMove = mateInOne(frame.afterFen, frame.color);
  if (mateMove !== null) {
    return { fork: false, mateThreat: true, sacrifice: false, arrows: [mateMove] };
  }

  const followUp = followUpThreat(frame.afterFen, frame.color);
  if (followUp.fork || followUp.mate) {
    return {
      fork: followUp.fork,
      mateThreat: followUp.mate,
      sacrifice: false,
      arrows: followUp.arrows
    };
  }

  if (!offersPiece(frame.beforeFen, frame.afterFen, { color: frame.color, to: landed })) {
    return NO_THREAT;
  }
  const taker = captureOrigins(frame.afterFen, landed)[0];
  return {
    fork: false,
    mateThreat: false,
    sacrifice: true,
    arrows: taker === undefined ? [] : [{ from: taker, to: landed }]
  };
}

/** The shapes one move has, without the arrow work a played move needs. */
function immediateThreats(frame: Readonly<ThreatFrame>): TacticalThreat {
  const forked = forkedSquares(frame.beforeFen, frame.afterFen, frame.uci);
  return {
    fork: forkWinsMaterial(frame.afterFen, frame.color, forked),
    mateThreat: threatensMate(frame.afterFen),
    sacrifice: offersPiece(frame.beforeFen, frame.afterFen, {
      color: frame.color,
      to: frame.uci.slice(2, 4)
    })
  };
}

/**
 * The yellow arrows that explain a tricky move: the threat the opponent has to
 * solve, drawn the way Chess.com draws it — from the square the threat lands on
 * to the piece it wins.
 */
export function trickyArrows(
  beforeFen: string,
  afterFen: string,
  uci: string,
  color: Color
): readonly ThreatArrow[] {
  try {
    return playedThreats({ color, beforeFen, afterFen, uci }).arrows;
  } catch {
    return [];
  }
}

/**
 * The tricky shapes the engine's own move has, or null when there is no engine
 * move to replay.
 */
function engineThreats(
  color: Color,
  beforeFen: string,
  bestUci: string | null
): TacticalThreat | null {
  if (!bestUci) return null;
  const chess = new Chess(beforeFen);
  if (!moveFromUci(chess, bestUci)) return null;
  return immediateThreats({ color, beforeFen, afterFen: chess.fen(), uci: bestUci });
}

function sameKindOfThreat(
  played: Readonly<TacticalThreat>,
  best: Readonly<TacticalThreat>
): boolean {
  return (
    (played.fork && best.fork) ||
    (played.mateThreat && best.mateThreat) ||
    (played.sacrifice && best.sacrifice)
  );
}

/**
 * A "tricky" move is Chess.com's label for a Good move or an Inaccuracy that
 * puts the opponent in a hard spot — "an OK move that is difficult to play
 * against". It is a sacrifice or a tactical threat, a fork or a checkmate
 * threat, that the best move does not share ("if the best move also threatens
 * checkmate, you just picked the wrong one"). Retreats, simple recaptures and
 * castling do not count.
 *
 * A threat can also be one move away, which is what "sets something up" means:
 * 9...Rc8 in a recent game threatens ...Qa5+, a check that wins the hanging
 * bishop on b5. Those follow-ups are looked for only when the move makes no
 * threat of its own, and they are not compared against the engine's move: the
 * engine's own line keeps whatever the position already offered.
 *
 * The rating clause — "most players at your rating wouldn't play it" — belongs to
 * the caller: with a Maia read of the position at the game's ratings, a move a
 * player of that rating plays more than rarely is ordinary, and the label is
 * dropped before this test is asked.
 */
function isTricky(input: ReviewInput, index: number): boolean {
  const frames = moveFrames(input, index);
  if (!frames) return false;
  const { move, beforeFen, afterFen } = frames;
  // The obvious moves are never a hard spot: taking a piece back, walking a
  // piece to safety, or castling.
  if (isRecapture(input, index) || isRetreat(move) || isCastle(move)) return false;

  const played = playedThreats({ color: move.color, beforeFen, afterFen, uci: playedUci(move) });
  if (!played.fork && !played.mateThreat && !played.sacrifice) return false;

  const analysis = input.analyses[index];
  const bestLine = lineAt(analysis, 1) ?? analysis?.lines[0];
  const bestUci = analysis?.bestMoveUci ?? bestLine?.pv[0] ?? null;
  const best = engineThreats(move.color, beforeFen, bestUci);
  return best === null || !sameKindOfThreat(played, best);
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

    const human = input.human?.[index] ?? null;
    const nearlyBest = isBest || winDrop <= REVIEW_THRESHOLDS.brilliantBestSlack;
    // Brilliant and ingenious share the same "sound and still winnable" frame;
    // only the sacrifice test differs. With a Maia read the frame is judged at
    // the game's ratings: at 500 Elo a +7 position is a coin flip, not a win, so
    // 11.Nxg6 in one of the reference games is a sacrifice worth calling
    // brilliant even though the engine's curve already has the mover at 94%.
    const frameBefore = human === null ? winBefore : human.winBefore;
    const frameAfter = human === null ? winAfter : human.winAfter;
    const sacrificeFrame =
      nearlyBest &&
      !forced &&
      frameBefore <= REVIEW_THRESHOLDS.brilliantWinCeiling &&
      frameAfter >= REVIEW_THRESHOLDS.brilliantWinFloor;
    const brilliant =
      sacrificeFrame &&
      offersPiece(fen, fens[index + 1] ?? fen, { color: move.color, to: move.to });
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

    // Tricky relabels a move that already lost a little: the good and inaccuracy
    // bands. The static threat checks only run for moves that land in that band,
    // and only while the game is still being fought over: a fork in a position
    // that is already won or lost is not a hard spot for anyone. Inside the band
    // the mover always lost ground, so bounding the two ends bounds both sides.
    // Maia's policy at the game's ratings adds Chess.com's rarity clause: a move
    // that a player of that rating plays routinely is not a surprise.
    const rareMove = human === null || human.played < REVIEW_THRESHOLDS.trickyRareMove;
    const tricky =
      winDrop >= REVIEW_THRESHOLDS.excellent &&
      winDrop < REVIEW_THRESHOLDS.inaccuracy &&
      winBefore <= REVIEW_THRESHOLDS.trickyWinCeiling &&
      winAfter >= REVIEW_THRESHOLDS.trickyWinFloor &&
      rareMove &&
      isTricky(input, index);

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
    else if (winDrop < REVIEW_THRESHOLDS.good) quality = tricky ? 'tricky' : 'good';
    else if (winDrop < REVIEW_THRESHOLDS.inaccuracy) quality = tricky ? 'tricky' : 'inaccuracy';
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
