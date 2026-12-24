import { describe, expect, it } from 'vitest';

import { emphasisRuns } from '../src/lib/emphasis';

describe('emphasis in reading text', { tags: ['unit'] }, () => {
  it('marks text between asterisks as italic', () => {
    expect(emphasisRuns('his treatise *Sopra il giuoco* (On the game)')).toEqual([
      { text: 'his treatise ', italic: false },
      { text: 'Sopra il giuoco', italic: true },
      { text: ' (On the game)', italic: false }
    ]);
  });

  it('keeps two emphasised titles apart from the prose around them', () => {
    expect(emphasisRuns('*one* and *two*')).toEqual([
      { text: 'one', italic: true },
      { text: ' and ', italic: false },
      { text: 'two', italic: true }
    ]);
  });

  it('leaves an asterisk without a partner in the prose', () => {
    expect(emphasisRuns('two * three')).toEqual([{ text: 'two * three', italic: false }]);
    expect(emphasisRuns('*open')).toEqual([{ text: '*open', italic: false }]);
  });

  it('reads text without asterisks as plain', () => {
    expect(emphasisRuns('plain text')).toEqual([{ text: 'plain text', italic: false }]);
    expect(emphasisRuns('')).toEqual([]);
  });
});
