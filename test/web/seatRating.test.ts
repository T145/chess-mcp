import { describe, expect, it } from 'vitest';

import type { ProfileLink } from '../../src/shared/protocol.js';
import { seat } from './fixtures.js';
import { seatRating } from '../../web/src/lib/seatRating.js';

const LINK: ProfileLink = {
  platform: 'chesscom',
  username: 'Hikaru',
  rating: 3450,
  ratingType: 'blitz',
  avatarUrl: null,
  linkedAt: 1,
  updatedAt: 1
};

describe('seat rating display', { tags: ['unit'] }, () => {
  it('prefers a linked platform rating over the imported seat rating', () => {
    const imported = seat('human', 'Alice', 2300);
    expect(seatRating(imported, { links: [LINK] })).toEqual({
      value: 3450,
      title: '3450 blitz on Chess.com'
    });
  });

  it('falls through an unrated link to the imported seat rating', () => {
    const imported = seat('human', 'Alice', 2300);
    const unrated: ProfileLink = { ...LINK, rating: null, ratingType: null };
    expect(seatRating(imported, { links: [unrated] })).toEqual({
      value: 2300,
      title: '2300 rating from the imported game'
    });
  });

  it('uses the imported seat rating when no profile is available', () => {
    expect(seatRating(seat('human', 'Bob', 2450))).toEqual({
      value: 2450,
      title: '2450 rating from the imported game'
    });
  });

  it('uses a bot rating and returns null for an unrated seat', () => {
    expect(
      seatRating({
        kind: 'bot',
        name: 'Maia-3 1600',
        bot: { presetId: 'maia-3', rating: 1600 }
      })
    ).toEqual({ value: 1600, title: '1600 bot rating' });
    expect(seatRating(seat('human', 'Bob'))).toBeNull();
  });
});
