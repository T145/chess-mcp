import { Chess, type Move } from 'chess.js';
import { describe, expect, it } from 'vitest';

import { buildReview, lineCpWhite, REVIEW_THRESHOLDS } from '../src/review/classify.js';
import type { PositionEval, RawEngineLine } from '../src/engine/uci.js';
import type { Color, GameStatus, MoveRecord } from '../src/shared/protocol.js';
import { MATE_CP, winProbability } from '../src/shared/eval.js';
import { normalizeFen } from '../src/shared/openings.js';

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

describe('review classification', () => {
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
    expect(winProbability(0) - winProbability(-300)).toBeGreaterThan(
      REVIEW_THRESHOLDS.greatGap
    );
    expect(review.moves[0]?.quality).toBe('great');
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

  it('keeps a sound queen move as best when nothing can capture it', () => {
    const review = oneMove('e4', 0, 0, 'e2e4');
    expect(review.moves[0]?.quality).toBe('best');
  });

  it('converts mate scores using the side to move, not just the sign of the evaluation', () => {
    const whiteToMove = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';
    const blackToMove = '4k3/8/8/8/8/8/8/4K3 b - - 1 1';

    expect(lineCpWhite(mateLine(3), whiteToMove)).toBe(MATE_CP);
    expect(lineCpWhite(mateLine(-3), whiteToMove)).toBe(-MATE_CP);
    expect(lineCpWhite(mateLine(-3), blackToMove)).toBe(MATE_CP);
    expect(lineCpWhite(mateLine(3), blackToMove)).toBe(-MATE_CP);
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

    expect(review.evalGraph).toEqual([MATE_CP, MATE_CP]);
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
        : evaluation(fen, index === 0 ? 0 : -200, moves[index] ? `${moves[index].from}${moves[index].to}` : null)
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

    expect(review.moves.map((move) => move.quality)).toEqual([
      'book',
      'book',
      'book',
      'excellent'
    ]);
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
