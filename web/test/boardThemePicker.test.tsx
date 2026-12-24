import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BoardThemePicker } from '../src/components/BoardThemePicker';
import type { BoardThemeEntry } from '../src/lib/boardThemes';

function board(overrides: Readonly<Partial<BoardThemeEntry>> = {}): BoardThemeEntry {
  return {
    id: 'drop-9rdwe',
    name: 'February 2024',
    author: 'Chess.com',
    license: 'All rights reserved',
    licenseUrl: 'https://www.chess.com/legal',
    source: 'Chess.com',
    sourceUrl: 'https://www.chess.com',
    light: '#e0e0d0',
    dark: '#709050',
    texture: null,
    textureUrl: '/board-assets/drop-9rdwe.png',
    previewUrl: '/board-assets/drop-9rdwe/preview',
    board3dUrl: null,
    coordinatesUrl: null,
    ...overrides
  };
}

describe('the board picker', { tags: ['component'] }, () => {
  it('uses the square preview artwork for the swatch when there is one', () => {
    const { container } = render(
      <BoardThemePicker themes={[board()]} selectedId="drop-9rdwe" onSelect={() => {}} />
    );

    const swatch = container.querySelector<HTMLElement>('button > div');
    expect(swatch?.style.backgroundImage).toContain('/board-assets/drop-9rdwe/preview');
  });

  it('falls back to the texture when a board has no preview artwork', () => {
    const { container } = render(
      <BoardThemePicker
        themes={[board({ previewUrl: null })]}
        selectedId="drop-9rdwe"
        onSelect={() => {}}
      />
    );

    const swatch = container.querySelector<HTMLElement>('button > div');
    expect(swatch?.style.backgroundImage).toContain('/board-assets/drop-9rdwe.png');
  });

  it('orders its tiles alphabetically', () => {
    const { container } = render(
      <BoardThemePicker
        themes={[
          board({ id: 'zebra', name: 'Zebra' }),
          board({ id: 'alpha', name: 'Alpha' }),
          board({ id: 'middle', name: 'Middle' })
        ]}
        selectedId="alpha"
        onSelect={() => {}}
      />
    );

    expect(
      [...container.querySelectorAll('button')].map((button) => button.getAttribute('title'))
    ).toEqual(['Alpha', 'Middle', 'Zebra']);
  });
});
