import { describe, expect, it } from 'vitest';

import { forkedSquares, threatensMate } from '../src/shared/tactics.js';

describe('forked squares', { tags: ['unit'] }, () => {
  it('lists the pieces the moved knight newly attacks, most central first', () => {
    const before = '1r1r3k/8/8/8/1N6/8/8/4K3 w - - 0 1';
    const after = '1r1r3k/8/2N5/8/8/8/8/4K3 b - - 1 1';

    expect(forkedSquares(before, after, 'b4c6')).toEqual(['d8', 'b8']);
  });

  it('lists a single attacked piece, which is an attack rather than a fork', () => {
    // 9.h3 attacks the g4 bishop and nothing else.
    const h3Before = 'r2qk2r/pp2bppp/2n1pn2/3p2B1/3P2b1/2N2N2/PPP1BPPP/R2Q1RK1 w kq - 4 9';
    const h3After = 'r2qk2r/pp2bppp/2n1pn2/3p2B1/3P2b1/2N2N1P/PPP1BPP1/R2Q1RK1 b kq - 0 9';
    expect(forkedSquares(h3Before, h3After, 'h2h3')).toEqual(['g4']);
  });

  it('counts nothing when the opponent can simply capture the forking piece', () => {
    const coveredBefore = '1r1r3k/1p6/8/8/1N6/8/8/4K3 w - - 0 1';
    const coveredAfter = '1r1r3k/1p6/2N5/8/8/8/8/4K3 b - - 1 1';
    expect(forkedSquares(coveredBefore, coveredAfter, 'b4c6')).toEqual([]);
  });

  it('never counts the enemy king as a piece to capture', () => {
    // Qf6+ attacks the king on f1, which is a check, not a fork.
    const before = '6k1/8/3q4/8/8/8/8/5K2 b - - 1 1';
    const after = '6k1/8/5q2/8/8/8/8/5K2 w - - 2 1';
    expect(forkedSquares(before, after, 'd6f6')).toEqual([]);
  });
});

describe('checkmate threats', { tags: ['unit'] }, () => {
  it('sees a mate in one the mover could play next', () => {
    // 3.Qh5 threatens Qxf7#, which is why the engine scores the position.
    const afterQh5 = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 3';

    expect(threatensMate(afterQh5)).toBe(true);
  });

  it('reads a quiet position as no threat', () => {
    // 1.e4 — White threatens nothing.
    expect(threatensMate('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe(false);
  });

  it('leaves a checked opponent to answer the check', () => {
    // 2.Qh5+ — Black has to reply to the check, not to a mating idea.
    const afterQh5Check = 'rnbqkbnr/ppppp1pp/5p2/7Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2';

    expect(threatensMate(afterQh5Check)).toBe(false);
  });
});
