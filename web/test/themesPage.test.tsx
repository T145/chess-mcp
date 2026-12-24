import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemesPage } from '../src/components/ThemesPage';
import { setBoardBackground, setBoardTheme } from '../src/lib/boardThemes';
import { setPieceTheme } from '../src/lib/pieceThemes';

/** The API is a boundary: the page is tested against the shipped catalogs. */
const mocks = vi.hoisted(() => ({
  getPieceThemes: vi.fn<() => Promise<unknown>>(),
  getBoards: vi.fn<() => Promise<unknown>>(),
  getPreferences: vi.fn<() => Promise<unknown>>(),
  updatePreferences: vi.fn<() => Promise<unknown>>()
}));

vi.mock('../src/lib/api', () => ({ api: mocks }));

/** A catalog with one base set and one of its colour variants. */
const PIECE_THEMES = {
  themes: [
    {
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
    },
    {
      id: 'alpha',
      name: 'Alpha',
      author: 'Eric Bentzen',
      license: 'free for personal non commercial use',
      licenseUrl: 'http://www.enpassant.dk/chess/downl/alpha.zip',
      source: 'Lichess',
      sourceUrl: 'https://github.com/lichess-org/lila/tree/master/public/piece/alpha',
      kind: 'open',
      baseUrl: '/piece-theme-assets/alpha',
      extension: 'svg'
    },
    {
      id: 'alpha_ink',
      name: 'Alpha Ink',
      author: 'Eric Bentzen',
      license: 'free for personal non commercial use',
      licenseUrl: 'http://www.enpassant.dk/chess/downl/alpha.zip',
      source: 'ShareChess',
      sourceUrl: 'https://github.com/sharechess/sharechess/tree/main/public/pieces/alpha_ink',
      kind: 'local',
      baseUrl: '/piece-theme-assets/alpha_ink',
      extension: 'svg',
      variantOf: 'alpha'
    }
  ],
  status: { phase: 'ready', ready: 3, total: 3, error: null }
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.getPieceThemes.mockResolvedValue(PIECE_THEMES);
  mocks.getBoards.mockResolvedValue({ themes: [], backgrounds: [], status: null });
  mocks.getPreferences.mockResolvedValue({});
  mocks.updatePreferences.mockResolvedValue({});
  // The catalogs are module state, so every test starts from the shipped pick.
  setBoardTheme('board-default');
  setBoardBackground(null);
  setPieceTheme('chesscom-neo');
});

function previewTile(square: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-square="${square}"]`);
  if (found === null) throw new Error(`No preview tile for ${square}`);
  return found;
}

describe('the customization page', { tags: ['component'] }, () => {
  it('applies a board pick at once, with no Save or Cancel buttons', () => {
    render(<ThemesPage />);

    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    const before = previewTile('h8').style.backgroundColor;
    fireEvent.click(screen.getByRole('tab', { name: 'Boards' }));
    fireEvent.click(screen.getByRole('button', { name: 'Blue' }));

    expect(screen.getByRole('button', { name: 'Blue' }).getAttribute('aria-pressed')).toBe('true');
    expect(previewTile('h8').style.backgroundColor).not.toBe(before);
    expect(localStorage.getItem('chess-mcp:board-theme')).toBe('board-blue');
  });

  it('shows nine tiles of the chosen board beside the pickers', () => {
    render(<ThemesPage />);

    expect(document.querySelectorAll('[data-square]')).toHaveLength(9);
  });

  it('credits the theme the open tab is choosing', async () => {
    render(<ThemesPage />);

    // The Pieces tab opens first: the overview describes the set in the preview.
    expect(await screen.findByRole('heading', { name: 'Neo' })).toBeTruthy();
    const piecesCredit = screen.getByRole('region', { name: 'Neo credit' });
    expect(within(piecesCredit).getByRole('link', { name: 'Chess.com' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Boards' }));
    const credit = screen.getByRole('region', { name: 'Green credit' });
    expect(within(credit).getByRole('heading', { name: 'Green' })).toBeTruthy();
    expect(within(credit).getByRole('link', { name: 'Chess.com' })).toBeTruthy();
  });

  it('follows a hovered colour variant with its base set', async () => {
    render(<ThemesPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Alpha — 2 colours' }));
    fireEvent.mouseEnter(screen.getByRole('menuitemradio', { name: /Alpha Ink/u }));

    const credit = screen.getByRole('region', { name: 'Alpha Ink credit' });
    expect(within(credit).getByRole('heading', { name: 'Alpha Ink' })).toBeTruthy();
    expect(within(credit).getByText('Recolour of')).toBeTruthy();
    expect(within(credit).getByText('Alpha')).toBeTruthy();
  });
});
