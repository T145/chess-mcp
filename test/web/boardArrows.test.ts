import { describe, expect, it } from 'vitest';

import {
  bestMoveHint,
  enabledMoveArrows,
  forkArrows,
  reviewArrows
} from '../../web/src/lib/boardArrows.js';
import { moveReview, reviewSummary, START_FEN } from './fixtures.js';

/** A one-move review placed at the move's ply, padding the earlier plies. */
function reviewAt(move: ReturnType<typeof moveReview>) {
  const moves = Array.from({ length: move.ply }, (_, index) =>
    index + 1 === move.ply ? move : moveReview({ ply: index + 1 })
  );
  return reviewSummary({ moveCount: moves.length, evalGraph: moves.map(() => 0), moves });
}

/** A single-move review with only the fields this test cares about overridden. */
function reviewWith(overrides: Parameters<typeof moveReview>[0]) {
  return reviewSummary({ moves: [moveReview(overrides)] });
}

/** Positions around 6.Be2 from game bbb35a94. */
const BE2_BEFORE = 'r2qkbnr/pp2pppp/2n5/3p4/3P2b1/2N2N2/PPP2PPP/R1BQKB1R w KQkq - 4 6';
const BE2_AFTER = 'r2qkbnr/pp2pppp/2n5/3p4/3P2b1/2N2N2/PPP1BPPP/R1BQK2R b KQkq - 5 6';
const E6_AFTER = 'r2qkbnr/pp3ppp/2n1p3/3p4/3P2b1/2N2N2/PPP1BPPP/R1BQK2R w KQkq - 0 7';
const E6_PV = ['e7e6', 'e1g1', 'f8d6', 'c3b5', 'd6b8', 'c2c3'];

/** Positions around 13...Qb6 from game bbb35a94. */
const QB6_BEFORE = 'r2q1rk1/pp2bpp1/2n1pn1p/3p4/3P1B2/P1NQ1B1P/1PP2PP1/R4RK1 b - - 0 13';
const QB6_AFTER = 'r4rk1/pp2bpp1/1qn1pn1p/3p4/3P1B2/P1NQ1B1P/1PP2PP1/R4RK1 w - - 1 14';

/** Positions around 23...Rxc3 from game bbb35a94. */
const RC3_BEFORE = '2r3k1/p2n1pp1/2r1p2p/N2p4/1P6/P1P2P1P/5P2/2R2RK1 b - - 4 23';
const RC3_AFTER = '2r3k1/p2n1pp1/4p2p/N2p4/1P6/P1r2P1P/5P2/2R2RK1 w - - 0 24';

/** Positions around 9.h3 from game bbb35a94: the pawn attacks the defended g4 bishop. */
const H3_BEFORE = 'r2qk2r/pp2bppp/2n1pn2/3p2B1/3P2b1/2N2N2/PPP1BPPP/R2Q1RK1 w kq - 4 9';
const H3_AFTER = 'r2qk2r/pp2bppp/2n1pn2/3p2B1/3P2b1/2N2N1P/PPP1BPP1/R2Q1RK1 b kq - 0 9';

/** White is in check from the rook on e2; only a king capture answers it. */
const CHECK_BEFORE = '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1';
const CHECK_AFTER = '4k3/8/8/8/8/8/4K3/8 b - - 0 1';

/** White's queen moves to e7 and leaves Black in check. */
const GIVES_CHECK_BEFORE = '4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1';
const GIVES_CHECK_AFTER = '4k3/4Q3/8/8/8/8/8/4K3 b - - 0 1';

describe('enabled-move arrows', { tags: ['unit'] }, () => {
  it('points at the castling 6.Be2 freed', () => {
    expect(enabledMoveArrows(BE2_BEFORE, BE2_AFTER, 'f1e2')).toEqual([
      { from: 'e1', to: 'g1', tone: 'enabled' }
    ]);
  });

  it('points at the bishop 6...e6 developed, following the engine plan', () => {
    expect(enabledMoveArrows(BE2_AFTER, E6_AFTER, 'e7e6', E6_PV)).toEqual([
      { from: 'f8', to: 'd6', tone: 'enabled' }
    ]);
  });

  it('picks the safest central square for a freed bishop without an engine plan', () => {
    // c5 loses the bishop to the d4 pawn and a3 to b2, so d6 wins on safety
    // before the central-square tiebreak against e7 and b4.
    expect(enabledMoveArrows(BE2_AFTER, E6_AFTER, 'e7e6')).toEqual([
      { from: 'f8', to: 'd6', tone: 'enabled' }
    ]);
  });

  it('stays quiet when a move unlocks nothing worth pointing at', () => {
    // Nf3 frees g1 for the rook, but rooks are not development arrows.
    const after = 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1';
    expect(enabledMoveArrows(START_FEN, after, 'g1f3')).toEqual([]);
  });

  it('draws nothing while the mover is in check or the move gives check', () => {
    expect(enabledMoveArrows(CHECK_BEFORE, CHECK_AFTER, 'e1e2')).toEqual([]);
    expect(enabledMoveArrows(GIVES_CHECK_BEFORE, GIVES_CHECK_AFTER, 'e2e7')).toEqual([]);
  });
});

describe('fork arrows', { tags: ['unit'] }, () => {
  it('points the moved piece at each piece it forked', () => {
    expect(forkArrows(QB6_BEFORE, QB6_AFTER, 'd8b6')).toEqual([
      { from: 'b6', to: 'd4', tone: 'fork' },
      { from: 'b6', to: 'b2', tone: 'fork' }
    ]);
  });

  it('points a forked knight at both rooks, most central first', () => {
    const before = '1r1r3k/8/8/8/1N6/8/8/4K3 w - - 0 1';
    const after = '1r1r3k/8/2N5/8/8/8/8/4K3 b - - 1 1';
    expect(forkArrows(before, after, 'b4c6')).toEqual([
      { from: 'c6', to: 'd8', tone: 'fork' },
      { from: 'c6', to: 'b8', tone: 'fork' }
    ]);
  });

  it('draws nothing for a single attack, a capturable fork, or a check', () => {
    expect(forkArrows(H3_BEFORE, H3_AFTER, 'h2h3')).toEqual([]);
    const before = '1r1r3k/1p6/8/8/1N6/8/8/4K3 w - - 0 1';
    const after = '1r1r3k/1p6/2N5/8/8/8/8/4K3 b - - 1 1';
    expect(forkArrows(before, after, 'b4c6')).toEqual([]);
    expect(forkArrows(CHECK_BEFORE, CHECK_AFTER, 'e1e2')).toEqual([]);
    expect(forkArrows(GIVES_CHECK_BEFORE, GIVES_CHECK_AFTER, 'e2e7')).toEqual([]);
  });
});

describe('best-move arrow', { tags: ['unit'] }, () => {
  const review = reviewSummary({
    moves: [
      moveReview({ quality: 'excellent', uci: 'f1e2', bestMoveUci: 'h2h3', bestMoveSan: 'h3' })
    ]
  });

  it('points at the engine choice with the best icon when an excellent move left a better one', () => {
    expect(bestMoveHint(review, 1)).toEqual({
      from: 'h2',
      to: 'h3',
      tone: 'best',
      badge: 'best'
    });
  });

  it('uses the same icon arrow for the correction after a blunder', () => {
    const blunder = reviewSummary({
      moves: [moveReview({ quality: 'blunder', uci: 'a2a3', bestMoveUci: 'e2e4' })]
    });
    expect(bestMoveHint(blunder, 1)).toEqual({
      from: 'e2',
      to: 'e4',
      tone: 'best',
      badge: 'best'
    });
  });

  it('draws nothing for a good move, the engine choice, or an unreadable move', () => {
    expect(bestMoveHint(reviewWith({ quality: 'good', bestMoveUci: 'h2h3' }), 1)).toBeNull();
    expect(
      bestMoveHint(reviewWith({ quality: 'excellent', uci: 'f1e2', bestMoveUci: 'f1e2' }), 1)
    ).toBeNull();
    expect(bestMoveHint(reviewWith({ quality: 'excellent', bestMoveUci: null }), 1)).toBeNull();
    expect(bestMoveHint(reviewWith({ quality: 'excellent', bestMoveUci: 'zz99' }), 1)).toBeNull();
    expect(bestMoveHint(reviewWith({ quality: 'blunder', bestMoveUci: null }), 1)).toBeNull();
    expect(bestMoveHint(null, 1)).toBeNull();
    expect(bestMoveHint(review, 0)).toBeNull();
    expect(bestMoveHint(review, 2)).toBeNull();
  });
});

describe('review arrows for a ply', { tags: ['unit'] }, () => {
  it('combines the best-move hint with the moves 6.Be2 enabled', () => {
    const review = reviewAt(
      moveReview({
        ply: 11,
        color: 'white',
        san: 'Be2',
        uci: 'f1e2',
        quality: 'excellent',
        bestMoveUci: 'h2h3',
        bestMoveSan: 'h3',
        pv: ['h2h3', 'g4f3', 'd1f3']
      })
    );

    expect(reviewArrows({ review, ply: 11, beforeFen: BE2_BEFORE, afterFen: BE2_AFTER })).toEqual([
      { from: 'h2', to: 'h3', tone: 'best', badge: 'best' },
      { from: 'e1', to: 'g1', tone: 'enabled' }
    ]);
  });

  it('replaces the engine arrow with the book move but keeps the enabled arrows', () => {
    const review = reviewAt(
      moveReview({
        ply: 11,
        color: 'white',
        san: 'Be2',
        uci: 'f1e2',
        quality: 'excellent',
        bestMoveUci: 'h2h3'
      })
    );

    expect(
      reviewArrows({
        review,
        ply: 11,
        beforeFen: BE2_BEFORE,
        afterFen: BE2_AFTER,
        bookMove: { from: 'h2', to: 'h3' }
      })
    ).toEqual([
      { from: 'h2', to: 'h3', tone: 'book' },
      { from: 'e1', to: 'g1', tone: 'enabled' }
    ]);
  });

  it('adds the 13...Qb6 fork arrows beside the engine hint', () => {
    const review = reviewAt(
      moveReview({
        ply: 26,
        color: 'black',
        san: 'Qb6',
        uci: 'd8b6',
        quality: 'excellent',
        bestMoveUci: 'f8e8',
        bestMoveSan: 'Re8',
        pv: ['f8e8', 'c3e2', 'e7d6']
      })
    );

    expect(reviewArrows({ review, ply: 26, beforeFen: QB6_BEFORE, afterFen: QB6_AFTER })).toEqual([
      { from: 'f8', to: 'e8', tone: 'best', badge: 'best' },
      { from: 'b6', to: 'd4', tone: 'fork' },
      { from: 'b6', to: 'b2', tone: 'fork' }
    ]);
  });

  it('adds the 23...Rxc3 fork arrows', () => {
    const review = reviewAt(
      moveReview({
        ply: 46,
        color: 'black',
        san: 'Rxc3',
        uci: 'c6c3',
        quality: 'best',
        bestMoveUci: 'c6c3',
        bestMoveSan: 'Rxc3',
        pv: ['c6c3']
      })
    );

    expect(reviewArrows({ review, ply: 46, beforeFen: RC3_BEFORE, afterFen: RC3_AFTER })).toEqual([
      { from: 'c3', to: 'f3', tone: 'fork' },
      { from: 'c3', to: 'a3', tone: 'fork' },
      { from: 'c3', to: 'c1', tone: 'fork' }
    ]);
  });

  it('draws the threat behind a tricky move', () => {
    // 9...Rc8 in haweakere vs technopilot: Chess.com marks it tricky and draws
    // the ...Qa5+ fork it threatens, from a5 to the king and to the bishop.
    const before = 'r2qk1nr/pp3ppp/2n1p3/1BbpP3/5P2/5Q1P/PPP3P1/RNB1K2R b KQkq - 1 9';
    const after = '2rqk1nr/pp3ppp/2n1p3/1BbpP3/5P2/5Q1P/PPP3P1/RNB1K2R w KQk - 2 10';
    const tricky = reviewAt(
      moveReview({
        ply: 18,
        color: 'black',
        san: 'Rc8',
        uci: 'a8c8',
        quality: 'tricky',
        bestMoveUci: 'g8e7',
        bestMoveSan: 'Ne7',
        pv: ['g8e7']
      })
    );
    const ordinary = reviewAt(
      moveReview({
        ply: 18,
        color: 'black',
        san: 'Rc8',
        uci: 'a8c8',
        quality: 'inaccuracy',
        bestMoveUci: 'g8e7',
        bestMoveSan: 'Ne7',
        pv: ['g8e7']
      })
    );

    const arrows = reviewArrows({ review: tricky, ply: 18, beforeFen: before, afterFen: after });
    expect(arrows).toContainEqual({ from: 'a5', to: 'e1', tone: 'fork' });
    expect(arrows).toContainEqual({ from: 'a5', to: 'b5', tone: 'fork' });
    expect(
      reviewArrows({ review: ordinary, ply: 18, beforeFen: before, afterFen: after })
    ).not.toContainEqual({ from: 'a5', to: 'b5', tone: 'fork' });
  });

  it('draws the solid best arrow for a blunder instead of a hint', () => {
    const review = reviewAt(
      moveReview({
        ply: 11,
        color: 'white',
        san: 'Be2',
        uci: 'f1e2',
        quality: 'blunder',
        bestMoveUci: 'h2h3',
        pv: ['h2h3']
      })
    );

    const arrows = reviewArrows({
      review,
      ply: 11,
      beforeFen: BE2_BEFORE,
      afterFen: BE2_AFTER
    });
    expect(arrows).toEqual([
      { from: 'h2', to: 'h3', tone: 'best', badge: 'best' },
      { from: 'e1', to: 'g1', tone: 'enabled' }
    ]);
  });

  it('returns nothing for a ply without a reviewed move', () => {
    const review = reviewSummary({ moves: [moveReview()] });
    expect(reviewArrows({ review, ply: 0, beforeFen: BE2_BEFORE, afterFen: BE2_AFTER })).toEqual(
      []
    );
    expect(reviewArrows({ review, ply: 2, beforeFen: BE2_BEFORE, afterFen: BE2_AFTER })).toEqual(
      []
    );
  });
});
