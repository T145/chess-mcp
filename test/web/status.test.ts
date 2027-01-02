import { describe, expect, it } from 'vitest';

import {
  activeColor,
  describeStatus,
  movePairs,
  resultLabel,
  seatKindLabel,
  seatLabel
} from '../../web/src/lib/status.js';
import { publicGame, record, seat } from './fixtures.js';

describe('status labels', { tags: ['unit'] }, () => {
  it('describes a live game from the side to move and the check flag', () => {
    expect(describeStatus(publicGame({ turn: 'black' }))).toBe('Black to move');
    expect(describeStatus(publicGame({ turn: 'white', inCheck: true }))).toBe(
      'White to move — check!'
    );
  });

  it('names the winner in a decisive ending and the reason in a draw', () => {
    expect(
      describeStatus(publicGame({ status: { phase: 'checkmate', winner: 'white', reason: '' } }))
    ).toBe('Checkmate — White wins');
    expect(
      describeStatus(publicGame({ status: { phase: 'resigned', winner: 'black', reason: '' } }))
    ).toBe('Resignation — Black wins');
    expect(
      describeStatus(publicGame({ status: { phase: 'timeout', winner: 'white', reason: '' } }))
    ).toBe('Timeout — White wins');
    expect(
      describeStatus(publicGame({ status: { phase: 'draw', winner: null, reason: 'Stalemate' } }))
    ).toBe('Draw — Stalemate');
  });

  it('shows the kind for an open seat instead of its empty name', () => {
    expect(seatLabel(seat('open', ''))).toBe('Open seat');
    expect(seatLabel(seat('llm', 'Claude'))).toBe('Claude');
  });

  it('labels every seat kind, with a fallback for open seats', () => {
    expect(seatKindLabel(seat('bot', 'Maia-3'))).toBe('Bot');
    expect(seatKindLabel(seat('llm', 'Claude'))).toBe('LLM');
    expect(seatKindLabel(seat('human', 'Alice'))).toBe('Human');
    expect(seatKindLabel(seat('open', ''))).toBe('Open');
  });

  it('only gives a result label once the game is over', () => {
    expect(resultLabel(publicGame())).toBeNull();
    expect(
      resultLabel(publicGame({ status: { phase: 'checkmate', winner: 'black', reason: '' } }))
    ).toBe('Black wins');
    expect(
      resultLabel(publicGame({ status: { phase: 'draw', winner: null, reason: 'Repetition' } }))
    ).toBe('Draw');
  });

  it('pairs half-moves into numbered rows and leaves the unplayed half null', () => {
    const moves = [
      record('e4', 'e2', 'e4', 'white'),
      record('e5', 'e7', 'e5', 'black'),
      record('Nf3', 'g1', 'f3', 'white')
    ];
    const rows = movePairs(moves);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ number: 1, white: moves[0], black: moves[1] });
    expect(rows[1]).toMatchObject({ number: 2, white: moves[2], black: null });
    expect(movePairs([])).toEqual([]);
  });

  it('numbers a black-to-move custom start from its fullmove and first mover', () => {
    const moves = [
      record('e5', 'e7', 'e5', 'black'),
      record('Nf3', 'g1', 'f3', 'white'),
      record('Nc6', 'b8', 'c6', 'black'),
      record('Bb5', 'f1', 'b5', 'white')
    ];
    const rows = movePairs(moves, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 17');

    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ number: 17, white: null, black: moves[0] });
    expect(rows[1]).toMatchObject({ number: 18, white: moves[1], black: moves[2] });
    expect(rows[2]).toMatchObject({ number: 19, white: moves[3], black: null });
    expect(movePairs(moves.slice(0, 3), '4k3/8/8/8/8/8/8/4K3 b - - 0 1')[1]).toMatchObject({
      number: 2,
      white: moves[1],
      black: moves[2]
    });
  });

  it('reports the side to move only while the game is live', () => {
    expect(activeColor(publicGame({ turn: 'black' }))).toBe('black');
    expect(
      activeColor(publicGame({ status: { phase: 'checkmate', winner: 'white', reason: '' } }))
    ).toBeNull();
  });
});
