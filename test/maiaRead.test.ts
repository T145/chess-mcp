import { describe, expect, it } from 'vitest';

import { maiaRating } from '../src/review/maiaRead.js';

describe('Maia rating ladder', { tags: ['unit'] }, () => {
  it('rounds the rating a game records up to the next hundred', () => {
    expect(maiaRating(510)).toBe(600);
    expect(maiaRating(537)).toBe(600);
    expect(maiaRating(743)).toBe(800);
    expect(maiaRating(1000)).toBe(1000);
    expect(maiaRating(1501)).toBe(1600);
  });

  it('clamps to the band Maia was trained on', () => {
    expect(maiaRating(250)).toBe(600);
    expect(maiaRating(2900)).toBe(2600);
  });
});
