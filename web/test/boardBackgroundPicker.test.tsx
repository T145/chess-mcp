import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BoardBackgroundPicker } from '../src/components/BoardBackgroundPicker';
import type { BoardBackgroundEntry } from '../src/lib/boardThemes';

function background(id: string, name: string): BoardBackgroundEntry {
  return {
    id,
    name,
    author: 'Chess.com',
    license: 'All rights reserved',
    licenseUrl: 'https://www.chess.com/legal',
    source: 'Chess.com',
    sourceUrl: 'https://www.chess.com',
    file: 'background.png',
    url: `/background-assets/${id}`
  };
}

describe('the background picker', { tags: ['component'] }, () => {
  it('keeps None first and orders the backdrops alphabetically', () => {
    const { container } = render(
      <BoardBackgroundPicker
        backgrounds={[
          background('bg-zebra', 'Zebra'),
          background('bg-alpha', 'Alpha'),
          background('bg-middle', 'Middle')
        ]}
        selectedId="bg-middle"
        onSelect={() => {}}
      />
    );

    const buttons = [...container.querySelectorAll('button')];
    expect(buttons.map((button) => button.getAttribute('title'))).toEqual([
      null,
      'Alpha',
      'Middle',
      'Zebra'
    ]);
  });
});
