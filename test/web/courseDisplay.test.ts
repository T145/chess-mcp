import { describe, expect, it } from 'vitest';

import { displayCourseTitle } from '../../web/src/lib/courseDisplay.js';
import { course, courseOpening } from './fixtures.js';

describe('course titles', { tags: ['unit'] }, () => {
  it('drops the " course" suffix older courses stored', () => {
    const stored = course({ title: 'Italian Game course', opening: courseOpening('Italian Game') });

    expect(displayCourseTitle(stored)).toBe('Italian Game');
  });

  it('keeps a custom title that happens to differ from the opening name', () => {
    const stored = course({ title: 'My traps', opening: courseOpening('Italian Game') });

    expect(displayCourseTitle(stored)).toBe('My traps');
  });

  it('names a free-form study instead of showing its placeholder title', () => {
    expect(displayCourseTitle(course({ title: 'Opening course' }))).toBe('Untitled');
  });
});
