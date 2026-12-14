import { describe, expect, it } from 'vitest';

import { errorMessage } from '../../web/src/lib/errors.js';

describe('error messages', { tags: ['unit'] }, () => {
  it('uses the message of a thrown error', () => {
    expect(errorMessage(new Error('seat is taken'))).toBe('seat is taken');
  });

  it('stringifies a value that is not an error', () => {
    expect(errorMessage('network down')).toBe('network down');
    expect(errorMessage(404)).toBe('404');
  });

  it('does not crash on null or a plain object', () => {
    expect(errorMessage(null)).toBe('null');
    expect(errorMessage({ reason: 'nope' })).toBe('[object Object]');
  });
});
