import { DEFAULT_POSITION } from 'chess.js';
import { describe, expect, it } from 'vitest';

import { normalizeStartFen, playableStartFen } from '../src/shared/startPosition.js';

const KING_AND_PAWN = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
const FOOLS_MATE = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
const STALEMATE = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';

describe('starting positions', { tags: ['unit'] }, () => {
  it('normalises a FEN with missing move counters', () => {
    expect(normalizeStartFen('  4k3/8/8/8/8/8/4P3/4K3 w - -  ')).toBe(KING_AND_PAWN);
    expect(normalizeStartFen(DEFAULT_POSITION)).toBe(DEFAULT_POSITION);
  });

  it('refuses an empty, malformed, or impossible FEN', () => {
    expect(() => normalizeStartFen('   ')).toThrow(/empty/u);
    expect(() => normalizeStartFen('not a fen')).toThrow(/not a valid FEN/u);
    expect(() => normalizeStartFen('4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1')).toThrow(/9 pawns/u);
    // chess.js refuses two kings in its own parser; either message names the defect.
    expect(() => normalizeStartFen('4k3/8/8/8/8/8/4K3/4K3 w - - 0 1')).toThrow(/valid FEN|kings/u);
    expect(() => normalizeStartFen('4k3/8/8/8/8/8/8/4RK2 w - - 0 1')).toThrow(
      /black king on e8 can be captured/u
    );
  });

  it('accepts a playable custom position and the standard start', () => {
    expect(playableStartFen(KING_AND_PAWN)).toBe(KING_AND_PAWN);
    expect(playableStartFen(DEFAULT_POSITION)).toBe(DEFAULT_POSITION);
  });

  it('clears castling and en passant rights the board cannot support', () => {
    // No rooks on the back rank: KQ cannot castle.
    expect(normalizeStartFen('4k3/8/8/8/8/8/P7/4K3 w KQ - 0 1')).toBe(
      '4k3/8/8/8/8/8/P7/4K3 w - - 0 1'
    );
    // Only the h1 rook: K survives, Q is dropped.
    expect(normalizeStartFen('4k3/8/8/8/8/8/8/4K2R w KQ - 0 1')).toBe(
      '4k3/8/8/8/8/8/8/4K2R w K - 0 1'
    );
    // Both sides castled-ready: every right stays.
    expect(normalizeStartFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')).toBe(
      'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'
    );
    // e6 names a capture with no black pawn on e5 to capture.
    expect(normalizeStartFen('4k3/8/8/3P4/8/8/8/4K3 w - e6 0 1')).toBe(
      '4k3/8/8/3P4/8/8/8/4K3 w - - 0 1'
    );
    // A real double push (white e2-e4) keeps the target square.
    expect(normalizeStartFen('4k3/8/8/8/4P3/8/8/4K3 b - e3 0 1')).toBe(
      '4k3/8/8/8/4P3/8/8/4K3 b - e3 0 1'
    );
    // The origin square e2 is still occupied, so no double push happened.
    expect(normalizeStartFen('4k3/8/8/8/4P3/8/4P3/4K3 b - e3 0 1')).toBe(
      '4k3/8/8/8/4P3/8/4P3/4K3 b - - 0 1'
    );
  });

  it('refuses a position that is already over', () => {
    expect(() => playableStartFen(FOOLS_MATE)).toThrow(/already over \(checkmate\)/u);
    expect(() => playableStartFen(STALEMATE)).toThrow(/already over \(stalemate\)/u);
    // The analysis board accepts a finished position: it is there to examine it.
    expect(normalizeStartFen(FOOLS_MATE)).toBe(FOOLS_MATE);
  });
});
