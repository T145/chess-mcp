import { describe, expect, it } from 'vitest';

import {
  GAME_MODE,
  buildPreviewLine,
  createPreviewMode,
  resolveBoardView,
  reviewMode
} from '../../web/src/lib/boardMode.js';
import { moveReview, publicGame, record } from './fixtures.js';

const MOVES = [
  record('e4', 'e2', 'e4', 'white'),
  record('e5', 'e7', 'e5', 'black')
];

const GAME = publicGame({
  moves: MOVES,
  fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  lastMove: MOVES[1] ?? null
});

const MISS = moveReview({
  ply: 1,
  color: 'white',
  san: 'a3',
  uci: 'a2a3',
  quality: 'miss',
  bestMoveUci: 'e2e4',
  bestMoveSan: 'e4',
  pv: ['e2e4', 'e7e5']
});

describe('board modes', { tags: ['unit'] }, () => {
  it('serves the live/final game position in game mode', () => {
    const view = resolveBoardView(GAME, GAME_MODE);

    expect(view.kind).toBe('game');
    expect(view.fen).toBe(GAME.fen);
    expect(view.moves).toEqual(GAME.moves);
    expect(view.lastMove).toEqual(GAME.lastMove);
  });

  it('serves the reviewed ply and its played history in review mode', () => {
    const view = resolveBoardView(GAME, reviewMode(1));

    expect(view.kind).toBe('review');
    expect(view.moves.map((move) => move.san)).toEqual(['e4']);
    expect(view.lastMove?.san).toBe('e4');
    expect(view.fen.split(' ')[1]).toBe('b');
  });

  it('walks the engine line in preview mode', () => {
    const line = buildPreviewLine(publicGame(), MISS);
    const mode = createPreviewMode(MISS, line, 2);
    expect(mode).not.toBeNull();
    if (!mode) throw new Error('Expected a preview mode');

    const view = resolveBoardView(publicGame(), mode);
    expect(view.kind).toBe('preview');
    expect(view.moves.map((move) => move.san)).toEqual(['e4', 'e5']);
    expect(view.lastMove?.san).toBe('e5');
    expect(view.fen.split(' ')[1]).toBe('w');
  });

  it('rejects a preview step outside the line', () => {
    const line = buildPreviewLine(publicGame(), MISS);

    expect(createPreviewMode(MISS, line, 0)).toBeNull();
    expect(createPreviewMode(MISS, line, line.length + 1)).toBeNull();
  });
});
