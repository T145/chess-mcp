import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ThemePreview } from '../src/components/ThemePreview';
import type { BoardThemeEntry } from '../src/lib/boardThemes';
import type { PieceThemeCatalogEntry } from '../src/lib/pieceThemes';

const LIGHT = 'rgb(240, 217, 181)';
const DARK = 'rgb(181, 136, 99)';

const PIECES: PieceThemeCatalogEntry = {
  id: 'chesscom-neo',
  name: 'Neo',
  author: 'Chess.com',
  license: 'All rights reserved',
  licenseUrl: 'https://www.chess.com/legal',
  source: 'Chess.com',
  sourceUrl: 'https://www.chess.com',
  kind: 'local',
  baseUrl: '/piece-theme-assets/chesscom-neo',
  extension: 'png'
};

function board(textureUrl: string | null): BoardThemeEntry {
  return {
    id: 'board-brown',
    name: 'Brown',
    author: 'author',
    license: 'license',
    licenseUrl: 'licenseUrl',
    source: 'source',
    sourceUrl: 'sourceUrl',
    light: LIGHT,
    dark: DARK,
    texture: 'brown',
    textureUrl,
    previewUrl: null,
    board3dUrl: null,
    coordinatesUrl: null
  };
}

function tiles(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-square]')];
}

function tile(square: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-square="${square}"]`);
  if (found === null) throw new Error(`No tile for ${square}`);
  return found;
}

describe('the theme preview', { tags: ['component'] }, () => {
  it('shows nine tiles of the one chosen board, its squares alternating', () => {
    render(<ThemePreview board={board(null)} pieces={PIECES} />);
    const squares = tiles();

    expect(squares.map((entry) => entry.dataset.square)).toEqual([
      'f8',
      'g8',
      'h8',
      'f7',
      'g7',
      'h7',
      'f6',
      'g6',
      'h6'
    ]);
    expect(new Set(squares.map((entry) => entry.style.backgroundColor))).toEqual(
      new Set([LIGHT, DARK])
    );
    // h8 is a dark square; its neighbour g8 is light.
    expect(tile('h8').style.backgroundColor).toBe(DARK);
    expect(tile('g8').style.backgroundColor).toBe(LIGHT);
  });

  it('crops the single board render into the nine tiles instead of repeating it', () => {
    const textureUrl = '/board-assets/board-brown.png';
    render(<ThemePreview board={board(textureUrl)} pieces={PIECES} />);
    const squares = tiles();

    for (const entry of squares) {
      expect(entry.style.backgroundImage).toContain(textureUrl);
      // The whole 8×8 render is stretched to eight tiles, so one tile is a square of it.
      expect(entry.style.backgroundSize).toBe('800% 800%');
    }
    expect(new Set(squares.map((entry) => entry.style.backgroundPosition)).size).toBe(9);
    // The corner of the board the preview shows is the render's own top-right.
    expect(tile('h8').style.backgroundPosition).toBe('100% 0%');
  });
});
