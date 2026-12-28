import { Chess, type Move } from 'chess.js';
import { describe, expect, it } from 'vitest';

import { buildReview, lineCpWhite, REVIEW_THRESHOLDS } from '../src/shared/classify.js';
import type { PositionEval, RawEngineLine } from '../src/engine/uci.js';
import type { Color, GameStatus, MoveRecord } from '../src/shared/protocol.js';
import { MATE_CP, mateDistance, mateScore, winProbability } from '../src/shared/eval.js';
import { normalizeFen } from '../src/shared/openings.js';
import { SAMPLE_GAMES, moverOf, type SampleGame } from './sampleGames.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const PLAYING: GameStatus = { phase: 'playing', winner: null, reason: '' };

function turnOf(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/** Build an engine line from a White-POV score. */
function line(fen: string, cpWhite: number, uci: string, multipv = 1): RawEngineLine {
  const cp = turnOf(fen) === 'white' ? cpWhite : -cpWhite;
  return { multipv, cp, mate: null, pv: [uci], depth: 14, bound: false };
}

/** A mate score from the side-to-move's point of view, as Stockfish reports it. */
function mateLine(mate: number): RawEngineLine {
  return { multipv: 1, cp: null, mate, pv: [], depth: 14, bound: false };
}

function evaluation(
  fen: string,
  cpWhite: number,
  best: string | null,
  secondCpWhite?: number
): PositionEval {
  const lines = [line(fen, cpWhite, best ?? '0000', 1)];
  if (secondCpWhite !== undefined) lines.push(line(fen, secondCpWhite, 'a7a6', 2));
  return { bestMoveUci: best, lines, depth: 14 };
}

/** A reply line (the engine's PV from the position after the played move). */
function replyEvaluation(fen: string, cpWhite: number, pv: readonly string[]): PositionEval {
  const best = pv[0] ?? null;
  return {
    bestMoveUci: best,
    lines: best ? [{ ...line(fen, cpWhite, best), pv: [...pv] }] : [],
    depth: 14
  };
}

/**
 * One-move review whose played move is the engine's top choice and whose reply
 * line is supplied, so the brilliant/sacrifice rules can be exercised directly.
 */
function brilliantCandidate(options: {
  readonly fen: string;
  readonly san: string;
  readonly cpBefore: number;
  readonly cpAfter: number;
  readonly replyPv: readonly string[];
}) {
  const chess = new Chess(options.fen);
  const move = chess.move(options.san);
  const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
  const after = chess.fen();
  return buildReview({
    gameId: 'brilliant-candidate',
    initialFen: options.fen,
    moves: [record(move)],
    fens: [options.fen, after],
    analyses: [
      evaluation(options.fen, options.cpBefore, uci),
      replyEvaluation(after, options.cpAfter, options.replyPv)
    ],
    finalStatus: PLAYING,
    engineName: 'Fakefish',
    depth: 14,
    durationMs: 1,
    now: 1
  });
}

/** A mate score from the side-to-move's point of view, as Stockfish reports it. */
function mateEvaluation(fen: string, mate: number, best: string | null): PositionEval {
  return {
    bestMoveUci: best,
    lines: [{ multipv: 1, cp: null, mate, pv: best ? [best] : [], depth: 14, bound: false }],
    depth: 14
  };
}

function record(move: Readonly<Move>): MoveRecord {
  return {
    san: move.san,
    from: move.from,
    to: move.to,
    color: move.color === 'w' ? 'white' : 'black',
    ...(move.promotion ? { promotion: move.promotion } : {})
  };
}

function oneMove(
  san: string,
  beforeCp: number,
  afterCp: number,
  best: string | null,
  secondCp?: number
) {
  const chess = new Chess(START);
  const move = chess.move(san);
  const fen0 = START;
  const fen1 = chess.fen();
  return buildReview({
    gameId: 'testgame',
    initialFen: START,
    moves: [record(move)],
    fens: [fen0, fen1],
    analyses: [evaluation(fen0, beforeCp, best, secondCp), evaluation(fen1, afterCp, 'e7e5')],
    finalStatus: PLAYING,
    engineName: 'Fakefish',
    depth: 14,
    durationMs: 10,
    now: 1
  });
}

/** White has a mate before Qb2; the played move is not the engine's Qb7#. */
function qb2Review(beforeMate: number, afterMate: number) {
  const fen0 = 'k7/8/2K5/8/8/8/8/1Q6 w - - 0 1';
  const fen1 = 'k7/8/2K5/8/8/8/1Q6/8 b - - 1 1';
  return buildReview({
    gameId: 'quick-mate',
    initialFen: fen0,
    moves: [{ san: 'Qb2', from: 'b1', to: 'b2', color: 'white' }],
    fens: [fen0, fen1],
    analyses: [mateEvaluation(fen0, beforeMate, 'b1b7'), mateEvaluation(fen1, afterMate, 'a8a7')],
    finalStatus: PLAYING,
    engineName: 'Fakefish',
    depth: 14,
    durationMs: 1,
    now: 1
  });
}

interface SampleReviewOptions {
  /** Override the engine's choice for the celebrated position. */
  readonly bestMoveUci?: string;
  /** Override the evaluation before the celebrated move (White's point of view). */
  readonly cpBeforeWhite?: number;
  /** Override the evaluation after the celebrated move (White's point of view). */
  readonly cpAfterWhite?: number;
}

/**
 * Review a reference game up to and including its celebrated move, with the fake
 * engine calling that move its own top choice and reporting the game's
 * evaluation. The ply before the sacrifice is the position under test.
 */
function sampleReview(game: Readonly<SampleGame>, options: Readonly<SampleReviewOptions> = {}) {
  const sans = [...game.moves];
  const celebratedSan = sans.pop();
  if (celebratedSan === undefined) throw new Error(`Sample game ${game.id} has no moves.`);

  const chess = new Chess();
  const fens = [chess.fen()];
  const moves: MoveRecord[] = [];
  for (const san of sans) {
    moves.push(record(chess.move(san)));
    fens.push(chess.fen());
  }

  const index = moves.length;
  const celebrated = record(chess.move(celebratedSan));
  moves.push(celebrated);
  fens.push(chess.fen());

  const uci = `${celebrated.from}${celebrated.to}${celebrated.promotion ?? ''}`;
  const analyses = fens.map((fen, ply) => {
    if (ply === index) {
      return evaluation(fen, options.cpBeforeWhite ?? game.cpWhite, options.bestMoveUci ?? uci);
    }
    if (ply === index + 1) return evaluation(fen, options.cpAfterWhite ?? game.cpWhite, null);
    return evaluation(fen, 0, null);
  });

  return buildReview({
    gameId: game.id,
    initialFen: fens[0] ?? START,
    moves,
    fens,
    analyses,
    finalStatus: PLAYING,
    engineName: 'Fakefish',
    depth: 14,
    durationMs: 1,
    now: 1
  });
}

describe('review classification', { tags: ['unit'] }, () => {
  it('labels the engine’s top move as best', () => {
    const review = oneMove('e4', 20, 20, 'e2e4');
    expect(review.moves[0]?.quality).toBe('best');
    expect(review.moves[0]?.bestMoveSan).toBe('e4');
    expect(review.accuracy.white).toBe(100);
    expect(review.evalGraph).toEqual([20, 20]);
    expect(review.counts.white.best).toBe(1);
  });

  it('classifies win-probability drops into the expected bands', () => {
    const cases: Array<[string, number, string]> = [
      ['excellent', -20, 'excellent'],
      ['good', -40, 'good'],
      ['inaccuracy', -60, 'inaccuracy'],
      ['mistake', -120, 'mistake'],
      ['blunder', -300, 'blunder']
    ];
    for (const [, drop, expected] of cases) {
      const review = oneMove('f3', 0, drop, 'e2e4');
      expect(review.moves[0]?.quality).toBe(expected);
    }
  });

  it('promotes the only good move to great', () => {
    const review = oneMove('e4', 0, 0, 'e2e4', -300);
    expect(winProbability(0) - winProbability(-300)).toBeGreaterThan(REVIEW_THRESHOLDS.greatGap);
    expect(review.moves[0]?.quality).toBe('great');
  });

  it('keeps an only-move recapture as best', () => {
    // 1.e4 d5 2.exd5 Qxd5: recapturing is the only move that avoids losing the
    // pawn and more, so the second line is far behind — but it is still just the
    // obvious recapture, not a great find.
    const chess = new Chess();
    const moves: MoveRecord[] = [];
    const fens = [chess.fen()];
    for (const san of ['e4', 'd5', 'exd5', 'Qxd5']) {
      moves.push(record(chess.move(san)));
      fens.push(chess.fen());
    }
    const beforeRecapture = fens[3] ?? START;
    const review = buildReview({
      gameId: 'recapture',
      initialFen: START,
      moves,
      fens,
      analyses: [
        evaluation(fens[0] ?? START, 20, 'e2e4'),
        evaluation(fens[1] ?? START, 20, 'e4d5'),
        evaluation(fens[2] ?? START, 20, 'e4d5'),
        evaluation(beforeRecapture, 0, 'd8d5', 900),
        evaluation(fens[4] ?? START, 0, 'g1f3')
      ],
      finalStatus: PLAYING,
      engineName: 'Fakefish',
      depth: 14,
      durationMs: 1,
      now: 1
    });

    expect(winProbability(0) - winProbability(-900)).toBeGreaterThan(REVIEW_THRESHOLDS.greatGap);
    expect(review.moves[3]?.san).toBe('Qxd5');
    expect(review.moves[3]?.quality).toBe('best');
  });

  it('detects a brilliant sacrifice that keeps the mover winning', () => {
    const fen0 = '4k3/8/6p1/8/8/8/4Q3/4K3 w - - 0 1';
    const fen1 = '4k3/8/6p1/7Q/8/8/8/4K3 b - - 1 1';
    const review = buildReview({
      gameId: 'sacrifice',
      initialFen: fen0,
      moves: [{ san: 'Qh5', from: 'e2', to: 'h5', color: 'white' }],
      fens: [fen0, fen1],
      analyses: [evaluation(fen0, 200, 'e2h5'), evaluation(fen1, 200, 'g6h5')],
      finalStatus: PLAYING,
      engineName: 'Fakefish',
      depth: 14,
      durationMs: 10,
      now: 1
    });

    expect(review.moves[0]?.quality).toBe('brilliant');
    expect(review.moves[0]?.quality).not.toBe('best');
  });

  // Regression cases from bot game 13de74bd, where the old one-ply material
  // check labelled four quiet moves "brilliant" (Nh2, Be2, Kf1, Kh3).
  it('does not call a pawn grab brilliant (13de74bd, 19.Nh2)', () => {
    // The reply line trades on d4 and then wins the h3 pawn: a pawn, not a piece.
    const review = brilliantCandidate({
      fen: '2q1r1k1/r2bnp2/1pn3p1/1Bpp2P1/P2PpB1p/2P1P2P/5P2/1R1QKN1R w K - 2 19',
      san: 'Nh2',
      cpBefore: 22,
      cpAfter: 24,
      replyPv: ['c5d4', 'c3d4', 'd7h3', 'b5f1', 'h3e6', 'f1e2']
    });

    expect(review.moves[0]?.quality).not.toBe('brilliant');
    expect(review.counts.white.brilliant).toBe(0);
  });

  it('does not call an immediate recapture a sacrifice (13de74bd, 21.Be2)', () => {
    // ...cxd4 22.cxd4 restores the material on the very next ply.
    const review = brilliantCandidate({
      fen: '2q1r1k1/r2bnp2/1pn3p1/2pp2P1/P2PpB1p/2P1P3/5P1N/1R1QKB1R w K - 2 21',
      san: 'Be2',
      cpBefore: 77,
      cpAfter: 72,
      replyPv: [
        'c5d4',
        'c3d4',
        'c6a5',
        'h2g4',
        'd7g4',
        'e2g4',
        'e7f5',
        'b1c1',
        'a5c4',
        'f4e5',
        'e8e5',
        'd4e5',
        'a7c7',
        'g4f5',
        'g6f5',
        'd1d5',
        'c7c5'
      ]
    });

    expect(review.moves[0]?.quality).not.toBe('brilliant');
  });

  it('does not call a loose pawn a sacrifice (13de74bd, 24.Kf1)', () => {
    // ...Rxa4 wins an undefended pawn; only pawns disappear, so it is not brilliant.
    const review = brilliantCandidate({
      fen: 'q3r3/r3npk1/1pn3p1/2pp2P1/P2PpBBp/2P1P3/5P2/1R1QK2R w K - 1 24',
      san: 'Kf1',
      cpBefore: 117,
      cpAfter: 130,
      replyPv: ['a7a4', 'f1g2', 'c5d4', 'c3d4', 'e8h8', 'b1b6']
    });

    expect(review.moves[0]?.quality).not.toBe('brilliant');
  });

  it('does not call a move brilliant when the mover is already winning (13de74bd, 37.Kh3)', () => {
    // Nxa7 wins the rook but Qxa7 recovers the knight: an exchange sacrifice in a
    // position that is already completely winning (+7.40), so it is not brilliant.
    const review = brilliantCandidate({
      fen: '1Qn5/R2B1pk1/6p1/3p2r1/2pPp2p/1nP1P3/5PK1/8 w - - 0 37',
      san: 'Kh3',
      cpBefore: 690,
      cpAfter: 740,
      replyPv: ['c8a7', 'b8a7', 'b3d2', 'd7e6', 'g5f5', 'e6f5']
    });

    expect(review.moves[0]?.quality).not.toBe('brilliant');
  });

  it('keeps a sustained exchange sacrifice brilliant while the game is in the balance', () => {
    // Same exchange sacrifice as 37.Kh3, but with a balanced evaluation.
    const review = brilliantCandidate({
      fen: '1Qn5/R2B1pk1/6p1/3p2r1/2pPp2p/1nP1P3/5PK1/8 w - - 0 37',
      san: 'Kh3',
      cpBefore: 150,
      cpAfter: 180,
      replyPv: ['c8a7', 'b8a7', 'b3d2', 'd7e6', 'g5f5', 'e6f5']
    });

    expect(review.moves[0]?.quality).toBe('brilliant');
  });

  it('keeps a sound queen move as best when nothing can capture it', () => {
    const review = oneMove('e4', 0, 0, 'e2e4');
    expect(review.moves[0]?.quality).toBe('best');
  });

  it('converts mate scores using the side to move, not just the sign of the evaluation', () => {
    const whiteToMove = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';
    const blackToMove = '4k3/8/8/8/8/8/8/4K3 b - - 1 1';

    expect(lineCpWhite(mateLine(3), whiteToMove)).toBe(mateScore(3, true));
    expect(lineCpWhite(mateLine(-3), whiteToMove)).toBe(mateScore(3, false));
    expect(lineCpWhite(mateLine(-3), blackToMove)).toBe(mateScore(3, true));
    expect(lineCpWhite(mateLine(3), blackToMove)).toBe(mateScore(3, false));
  });

  it('keeps a mate for the mover on the same side of the graph after the turn flips', () => {
    // White has a forced mate before Qb2; after the move Black is the side to
    // move and is still being mated. Stockfish reports that as a negative mate.
    const fen0 = 'k7/8/2K5/8/8/8/8/1Q6 w - - 0 1';
    const fen1 = 'k7/8/2K5/8/8/8/1Q6/8 b - - 1 1';
    const review = buildReview({
      gameId: 'mate-sign',
      initialFen: fen0,
      moves: [{ san: 'Qb2', from: 'b1', to: 'b2', color: 'white' }],
      fens: [fen0, fen1],
      analyses: [mateEvaluation(fen0, 2, 'b1b7'), mateEvaluation(fen1, -1, 'a8a7')],
      finalStatus: PLAYING,
      engineName: 'Fakefish',
      depth: 14,
      durationMs: 1,
      now: 1
    });

    expect(review.evalGraph).toEqual([mateScore(2, true), mateScore(1, true)]);
    expect(review.evalGraph.map((cp) => mateDistance(cp))).toEqual([2, 1]);
    expect(review.moves[0]?.quality).not.toBe('mistake');
    expect(review.moves[0]?.quality).not.toBe('blunder');
  });

  it('penalizes missing a forced mate even when still winning', () => {
    const review = oneMove('f3', MATE_CP, 500, 'e2e4');
    expect(review.moves[0]?.quality).toBe('miss');
  });

  it('labels a non-best move that lets a winning advantage slip as a miss', () => {
    const review = oneMove('f3', 900, 300, 'e2e4');
    expect(review.moves[0]?.quality).toBe('miss');
    expect(review.counts.white.miss).toBe(1);
  });

  it('never labels the engine’s best move as a miss', () => {
    const review = oneMove('e4', 900, 300, 'e2e4');
    expect(review.moves[0]?.quality).toBe('best');
  });

  it('keeps throwing the win away as a blunder, not a miss', () => {
    const review = oneMove('f3', 900, -300, 'e2e4');
    expect(review.moves[0]?.quality).toBe('blunder');
  });

  it('labels a lost forced mate as a miss while the mover is still winning', () => {
    const fen0 = 'k7/8/2K5/8/8/8/8/1Q6 w - - 0 1';
    const fen1 = 'k7/8/2K5/8/8/8/1Q6/8 b - - 1 1';
    const review = buildReview({
      gameId: 'lost-mate',
      initialFen: fen0,
      moves: [{ san: 'Qb2', from: 'b1', to: 'b2', color: 'white' }],
      fens: [fen0, fen1],
      analyses: [mateEvaluation(fen0, 2, 'b1b7'), evaluation(fen1, 500, 'a8a7')],
      finalStatus: PLAYING,
      engineName: 'Fakefish',
      depth: 14,
      durationMs: 1,
      now: 1
    });

    expect(review.moves[0]?.quality).toBe('miss');
  });

  it('labels a significantly delayed quick mate as a miss', () => {
    const review = qb2Review(2, -4);
    expect(review.moves[0]?.quality).toBe('miss');
  });

  it('does not call a one-ply mate delay a miss', () => {
    const review = qb2Review(1, -1);
    expect(review.moves[0]?.quality).not.toBe('miss');
  });

  it('uses mate scores at the end of a game', () => {
    const chess = new Chess();
    const moves: MoveRecord[] = [];
    const fens = [chess.fen()];
    for (const san of ['f3', 'e5', 'g4', 'Qh4#']) {
      moves.push(record(chess.move(san)));
      fens.push(chess.fen());
    }
    const analyses = fens.map((fen, index) =>
      index === fens.length - 1
        ? { bestMoveUci: null, lines: [], depth: 14 }
        : evaluation(
            fen,
            index === 0 ? 0 : -200,
            moves[index] ? `${moves[index].from}${moves[index].to}` : null
          )
    );
    analyses[3] = evaluation(fens[3] ?? START, 0, 'd8h4');

    const review = buildReview({
      gameId: 'fools',
      initialFen: START,
      moves,
      fens,
      analyses,
      finalStatus: { phase: 'checkmate', winner: 'black', reason: 'checkmate' },
      engineName: 'Fakefish',
      depth: 14,
      durationMs: 10,
      now: 1
    });

    expect(review.evalGraph.at(-1)).toBe(-MATE_CP);
    expect(review.moves.at(-1)?.quality).toBe('best');
    expect(review.counts.black.best).toBe(2);
  });

  it('labels theory moves as book while keeping the engine metrics', () => {
    const chess = new Chess(START);
    const fens = [chess.fen()];
    const moves: MoveRecord[] = [];
    for (const san of ['e4', 'e5', 'Nf3', 'h6']) {
      const move = chess.move(san);
      moves.push(record(move));
      fens.push(chess.fen());
    }

    const keys = fens.map((fen) => normalizeFen(fen));
    const book = new Map<string, { eco: string; name: string } | null>([
      [keys[1]!, { eco: 'B00', name: "King's Pawn Game" }],
      [keys[2]!, { eco: 'C20', name: 'Open Game' }],
      [keys[3]!, { eco: 'C44', name: "King's Knight Opening" }]
    ]);

    const review = buildReview({
      gameId: 'bookgame',
      initialFen: START,
      moves,
      fens,
      analyses: fens.map((fen) => evaluation(fen, 20, 'e2e4')),
      finalStatus: PLAYING,
      engineName: 'Fakefish',
      depth: 14,
      durationMs: 1,
      book,
      now: 1
    });

    expect(review.moves.map((move) => move.quality)).toEqual(['book', 'book', 'book', 'excellent']);
    expect(review.counts.white.book).toBe(2);
    expect(review.counts.black.book).toBe(1);
    expect(review.opening).toEqual({ eco: 'C44', name: "King's Knight Opening" });
    expect(review.moves[0]?.opening?.eco).toBe('B00');
    expect(review.moves[0]?.bestMoveUci).toBe('e2e4');
    expect(review.accuracy.white).toBe(100);
  });

  it('rejects mismatched analysis input', () => {
    expect(() =>
      buildReview({
        gameId: 'bad',
        initialFen: START,
        moves: [],
        fens: [START],
        analyses: [],
        finalStatus: PLAYING,
        engineName: 'Fakefish',
        depth: 14,
        durationMs: 0
      })
    ).toThrow(/does not match/u);
  });
});

describe('ingenious classification', { tags: ['unit'] }, () => {
  it('labels the reference sacrifices from the most-Brilliant-move survey', () => {
    const labelled = SAMPLE_GAMES.map((game) => {
      const review = sampleReview(game);
      // The fixture is only meaningful while the celebrated move is the last ply.
      expect(game.moves).toHaveLength(game.ply);
      expect(review.counts[moverOf(game)].ingenious).toBe(1);
      return `${game.id} ${game.move}: ${review.moves.at(-1)?.quality}`;
    });

    expect(labelled).toEqual(SAMPLE_GAMES.map((game) => `${game.id} ${game.move}: ingenious`));
  });

  it('keeps a one-way sacrifice brilliant instead of ingenious', () => {
    // Qh5 hangs the queen to a single pawn: a sacrifice, but not a multi-way offer.
    const review = brilliantCandidate({
      fen: '4k3/8/6p1/8/8/8/4Q3/4K3 w - - 0 1',
      san: 'Qh5',
      cpBefore: 200,
      cpAfter: 200,
      replyPv: ['g6h5']
    });

    expect(review.moves[0]?.quality).toBe('brilliant');
  });

  it('does not upgrade a move that offers less than the position already did', () => {
    // The rook returns from a7, so the position after Kh3 offers fewer captures
    // than it did before the move.
    const review = brilliantCandidate({
      fen: '1Qn5/R2B1pk1/6p1/3p2r1/2pPp2p/1nP1P3/5PK1/8 w - - 0 37',
      san: 'Kh3',
      cpBefore: 150,
      cpAfter: 180,
      replyPv: ['c8a7', 'b8a7', 'b3d2', 'd7e6', 'g5f5', 'e6f5']
    });

    expect(review.moves[0]?.quality).toBe('brilliant');
  });

  it('does not call an equal recapture ingenious (4.Nxc6 in a recent Maia game)', () => {
    // 1.e4 e5 2.Nf3 Bb4 3.Nxe5 Nc6 4.Nxc6: the knight captures a knight and is
    // recaptured, so two pawns can take it but White has not sacrificed anything.
    const position = new Chess();
    for (const san of ['e4', 'e5', 'Nf3', 'Bb4', 'Nxe5', 'Nc6']) position.move(san);

    const review = brilliantCandidate({
      fen: position.fen(),
      san: 'Nxc6',
      cpBefore: 275,
      cpAfter: 274,
      replyPv: ['b7c6', 'c2c3', 'b4e7', 'd2d4', 'g8f6', 'e8g8']
    });

    expect(review.moves[0]?.quality).not.toBe('ingenious');
    expect(review.counts.white.ingenious).toBe(0);
  });

  it('never labels a move that throws the advantage away ingenious', () => {
    // The same knight sacrifice, but the engine rates the result as equal.
    const review = sampleReview(SAMPLE_GAMES[0], { cpAfterWhite: 0 });

    expect(review.moves.at(-1)?.quality).not.toBe('ingenious');
  });

  it('never labels an already-completely-winning move ingenious', () => {
    // A move played from a winning position is not a brilliancy, however much
    // material it leaves on the board.
    const review = sampleReview(SAMPLE_GAMES[0], { cpBeforeWhite: 1_500, cpAfterWhite: 1_500 });

    expect(review.moves.at(-1)?.quality).not.toBe('ingenious');
  });

  it('only uses the label when the game is decided by it, not by an early ply', () => {
    // Every move of a reference game is reviewed, but only the sacrifice is
    // ingenious: nothing else offers material in more than one way.
    const review = sampleReview(SAMPLE_GAMES[0]);

    expect(review.moves.filter((move) => move.quality === 'ingenious')).toHaveLength(1);
    expect(review.moves.at(-1)?.ply).toBe(SAMPLE_GAMES[0].ply);
  });
});
