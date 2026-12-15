import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';

import { flipTurn, materialOffer, seeExchange } from '../src/shared/exchange.js';

describe('static exchange evaluation', { tags: ['unit'] }, () => {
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

  it('drops the en passant square when the turn flips', () => {
    expect(flipTurn('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')).toBe(
      '4k3/8/8/3pP3/8/8/8/4K3 b - - 0 1'
    );
    expect(flipTurn('4k3/8/8/8/8/8/8/4K3 b - - 3 7')).toBe('4k3/8/8/8/8/8/8/4K3 w - - 3 7');
  });
});
