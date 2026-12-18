import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';

import { flipTurn, materialOffer, seeExchange } from '../src/shared/exchange.js';

describe('static exchange evaluation', { tags: ['unit'] }, () => {
  // The attacker order is deliberately not pinned: every capture is tried with
  // the position restored, and the result is the max over the same set, so no
  // ordering (and no king value, which only feeds that order) is observable.
  it('wins the whole value of an undefended piece', () => {
    const position = new Chess('r6k/8/8/8/8/8/8/R6K w - - 0 1');
    expect(seeExchange(position, 'a8')).toBe(5);
  });

  it('finds nothing when the defender can recapture', () => {
    // The b8 king takes back on a8, so the swap of rooks is worth nothing.
    const position = new Chess('rk6/8/8/8/8/8/8/R6K w - - 0 1');
    expect(seeExchange(position, 'a8')).toBe(0);
  });

  it('sees the second attacker of a battery behind the first', () => {
    // Rxd8 Rxd8 Rxd8 leaves White a rook up, even though d8 is defended.
    const position = new Chess('3rr2k/8/8/8/8/8/3R4/3R3K w - - 0 1');
    expect(seeExchange(position, 'd8')).toBe(5);
  });

  it('treats an en passant capture as no capture at all', () => {
    // The d6 square holds no victim: the pawn taken in passing is beside it.
    const position = new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    expect(seeExchange(position, 'd6')).toBe(0);
  });

  it('keeps exploring at the depth guard and stops one ply past it', () => {
    // A defended rook zeroes out only once the recapture is played, so at the
    // limit a single ply is still resolved...
    const defended = new Chess('rk6/8/8/8/8/8/8/R6K w - - 0 1');
    expect(seeExchange(defended, 'a8', 16)).toBe(5);
    // ...while one ply further the exchange is cut off before it starts.
    const undefended = new Chess('r6k/8/8/8/8/8/8/R6K w - - 0 1');
    expect(seeExchange(undefended, 'a8', 17)).toBe(0);
  });

  it('keeps the best capture, not the last one tried', () => {
    // The c4 pawn takes the queen for a pawn (9); the d1 rook can only win it
    // for a rook (6), and the pawn is tried first.
    const position = new Chess('7k/8/5n2/3q4/2P5/8/8/3R2K1 w - - 0 1');
    expect(seeExchange(position, 'd5')).toBe(9);
  });

  it('leaves the position it inspects untouched', () => {
    const position = new Chess('3rr2k/8/8/8/8/8/3R4/3R3K w - - 0 1');
    const before = position.fen();
    seeExchange(position, 'd8');
    expect(position.fen()).toBe(before);
  });
});

describe('material on offer', { tags: ['unit'] }, () => {
  it('counts every way the opponent can take a hanging piece', () => {
    // The d4 knight is undefended; a pawn, a knight and the queen all attack it.
    const offer = materialOffer('3qk3/8/8/2p2n2/3N4/8/8/4K3 b - - 0 1', 'white');

    expect(offer.pieces).toEqual([{ square: 'd4', piece: 'n', value: 3, ways: 3 }]);
    expect(offer.ways).toBe(3);
    expect(offer.material).toBe(3);
  });

  it('reads the position even when the side on offer is still to move', () => {
    // White is to move here, so the captures have to be read from Black's side.
    const offer = materialOffer('3qk3/8/8/2p2n2/3N4/8/8/4K3 w - - 0 1', 'white');
    expect(offer.ways).toBe(3);
  });

  it('ignores losses below the material threshold', () => {
    // Only the b2 pawn is loose: one pawn, taken one way by the c3 pawn.
    const fen = '4k3/8/8/8/8/2p5/1P6/4K3 w - - 0 1';
    expect(materialOffer(fen, 'white', 2)).toEqual({ pieces: [], material: 0, ways: 0 });
    expect(materialOffer(fen, 'white', 1).ways).toBe(1);
  });

  it('counts ways per piece when the opponent can take more than one', () => {
    // The a6 bishop is hanging to the a8 rook (one way); the d4 knight to the
    // c5 pawn and the f5 knight (two ways).
    const offer = materialOffer('r3k3/8/B7/2p2n2/3N4/8/8/6K1 b - - 0 1', 'white');
    expect(offer.pieces).toEqual([
      { square: 'a6', piece: 'b', value: 3, ways: 1 },
      { square: 'd4', piece: 'n', value: 3, ways: 2 }
    ]);
    expect(offer.material).toBe(6);
    expect(offer.ways).toBe(3);
  });

  it('reads the board from the opponent of a black side on offer', () => {
    // Black is to move and Black is on offer, so White's captures are counted.
    const offer = materialOffer('3qk3/8/8/2p2n2/3N4/8/8/4K3 b - - 0 1', 'black');
    expect(offer.pieces).toEqual([{ square: 'f5', piece: 'n', value: 3, ways: 1 }]);
    expect(offer.ways).toBe(1);
  });

  it('offers nothing when the opponent has no captures at all', () => {
    const offer = materialOffer('4k3/8/8/8/8/8/8/4K3 b - - 0 1', 'white');
    expect(offer).toEqual({ pieces: [], material: 0, ways: 0 });
  });

  it('drops the en passant square when the turn flips', () => {
    expect(flipTurn('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')).toBe('4k3/8/8/3pP3/8/8/8/4K3 b - - 0 1');
    expect(flipTurn('4k3/8/8/8/8/8/8/4K3 b - - 3 7')).toBe('4k3/8/8/8/8/8/8/4K3 w - - 3 7');
    // A truncated FEN takes the neutral defaults for the missing fields.
    expect(flipTurn('4k3/8/8/8/8/8/8/4K3 w')).toBe('4k3/8/8/8/8/8/8/4K3 b - - 0 1');
    expect(flipTurn('')).toBe(' b - - 0 1');
  });
});
