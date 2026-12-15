import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MOVE_QUALITIES } from '../../src/shared/protocol.js';
import {
  badgeUrl,
  bestMoveArrow,
  BADGE_ROOT,
  isEvalMarkerQuality,
  QUALITY_STYLES
} from '../../web/src/lib/review.js';
import { moveReview, reviewSummary } from './fixtures.js';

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

describe('best-move arrow', { tags: ['unit'] }, () => {
  const blunder = moveReview({ quality: 'blunder', uci: 'a2a3', bestMoveUci: 'e2e4' });
  const review = reviewSummary({ moves: [blunder] });

  it('points from the engine move when the played move lost ground', () => {
    expect(bestMoveArrow(review, 1)).toEqual({ from: 'e2', to: 'e4' });
  });

  it('draws nothing for a good move, the engine choice, or a missing review', () => {
    expect(bestMoveArrow(reviewSummary({ moves: [moveReview({ quality: 'best' })] }), 1)).toBeNull();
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
