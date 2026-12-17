import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MOVE_QUALITIES } from '../../src/shared/protocol.js';
import {
  badgeUrl,
  bestLineMoves,
  bestLineRows,
  bestMoveArrow,
  BADGE_ROOT,
  isEvalMarkerQuality,
  QUALITY_STYLES
} from '../../web/src/lib/review.js';
import { moveReview, reviewSummary } from './fixtures.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The readable SAN-pair view used by the numbering assertions below. */
function sanPairs(fen: string, pv: readonly string[], ply: number) {
  return bestLineRows(fen, pv, ply).map((row) => ({
    number: row.number,
    white: row.white?.san ?? null,
    black: row.black?.san ?? null
  }));
}

const BADGE_DIR = fileURLToPath(new URL('../../web/public/badges/', import.meta.url));

describe('review badges', { tags: ['unit'] }, () => {
  it('has a label and a mirrored badge for every quality the server can send', () => {
    for (const quality of MOVE_QUALITIES) {
      const style = QUALITY_STYLES[quality];
      expect(style.label).not.toBe('');
      expect(style.badge).toMatch(/^classification-.+\.svg$/u);
      expect(badgeUrl(quality)).toBe(`${BADGE_ROOT}/${style.badge}`);
    }
  });

  it('ships the artwork every style points at', () => {
    const missing = MOVE_QUALITIES.filter(
      (quality) => !existsSync(path.join(BADGE_DIR, QUALITY_STYLES[quality].badge))
    );
    expect(missing).toEqual([]);
  });

  it('marks only the four qualities that turn the evaluation graph', () => {
    expect(isEvalMarkerQuality('inaccuracy')).toBe(true);
    expect(isEvalMarkerQuality('blunder')).toBe(true);
    expect(isEvalMarkerQuality('best')).toBe(false);
    expect(isEvalMarkerQuality('forced')).toBe(false);
  });
});

describe('best-line variation preview', { tags: ['unit'] }, () => {
  it('turns a white-to-move PV into numbered SAN pairs', () => {
    expect(sanPairs(START, ['e2e4', 'e7e5', 'g1f3', 'b8c6'], 1)).toEqual([
      { number: 1, white: 'e4', black: 'e5' },
      { number: 2, white: 'Nf3', black: 'Nc6' }
    ]);
  });

  it('opens with the black move when the reviewed move is Black', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    expect(sanPairs(fen, ['e7e5', 'g1f3', 'b8c6'], 2)).toEqual([
      { number: 1, white: null, black: 'e5' },
      { number: 2, white: 'Nf3', black: 'Nc6' }
    ]);
  });

  it('stops at the first malformed or illegal move instead of inventing SAN', () => {
    expect(sanPairs(START, ['e2e4', 'zz99', 'g1f3'], 1)).toEqual([
      { number: 1, white: 'e4', black: null }
    ]);
    expect(sanPairs(START, [], 1)).toEqual([]);
  });

  it('carries the resulting FEN and side for board previews', () => {
    const moves = bestLineMoves(START, ['e2e4', 'e7e5']);

    expect(moves).toHaveLength(2);
    expect(moves[0]).toMatchObject({
      san: 'e4',
      from: 'e2',
      to: 'e4',
      color: 'white',
      promotion: null
    });
    expect(moves[0]?.fen.split(' ')[1]).toBe('b');
    expect(moves[1]?.fen.split(' ')[1]).toBe('w');
  });
});

describe('best-move arrow', { tags: ['unit'] }, () => {
  const blunder = moveReview({ quality: 'blunder', uci: 'a2a3', bestMoveUci: 'e2e4' });
  const review = reviewSummary({ moves: [blunder] });

  it('points from the engine move when the played move lost ground', () => {
    expect(bestMoveArrow(review, 1)).toEqual({ from: 'e2', to: 'e4' });
  });

  it('draws nothing for a good move, the engine choice, or a missing review', () => {
    expect(
      bestMoveArrow(reviewSummary({ moves: [moveReview({ quality: 'best' })] }), 1)
    ).toBeNull();
    expect(bestMoveArrow(reviewSummary({ moves: [blunder] }), null)).toBeNull();
    expect(bestMoveArrow(null, 1)).toBeNull();
  });

  it('draws nothing when the engine move is the played move or is unreadable', () => {
    const same = moveReview({ quality: 'mistake', uci: 'e2e4', bestMoveUci: 'e2e4' });
    expect(bestMoveArrow(reviewSummary({ moves: [same] }), 1)).toBeNull();

    const malformed = moveReview({ quality: 'miss', uci: 'a2a3', bestMoveUci: 'zz99' });
    expect(bestMoveArrow(reviewSummary({ moves: [malformed] }), 1)).toBeNull();

    const hopeless = moveReview({ quality: 'blunder', uci: 'a2a3', bestMoveUci: null });
    expect(bestMoveArrow(reviewSummary({ moves: [hopeless] }), 1)).toBeNull();
  });

  it('draws nothing for a ply outside the reviewed game', () => {
    expect(bestMoveArrow(review, 0)).toBeNull();
    expect(bestMoveArrow(review, 2)).toBeNull();
  });
});
