import { beforeEach, describe, expect, it, vi } from 'vitest';

import { baseBoardCatalog } from '../../src/shared/boardCatalog';
import {
  loadBoardCatalog,
  setBoardBackground,
  setBoardBackgroundInGame,
  syncBoardWithAccount
} from '../src/lib/boardThemes';

const mocks = vi.hoisted(() => ({
  getBoards: vi.fn<() => Promise<unknown>>(),
  getPreferences: vi.fn<() => Promise<unknown>>(),
  updatePreferences: vi.fn<() => Promise<unknown>>()
}));

vi.mock('../src/lib/api', () => ({ api: mocks }));

const CATALOG = {
  ...baseBoardCatalog(),
  backgrounds: [
    {
      id: 'bg-c4wi9',
      name: "Bots - Martin's Family",
      author: 'Chess.com',
      license: 'All rights reserved',
      licenseUrl: 'https://www.chess.com/legal',
      source: 'Chess.com',
      sourceUrl: 'https://www.chess.com',
      file: 'background.png',
      url: '/background-assets/bg-c4wi9',
      gameUrl: '/background-assets/bg-c4wi9/game'
    },
    {
      id: 'bg-light',
      name: 'Light',
      author: 'Chess.com',
      license: 'All rights reserved',
      licenseUrl: 'https://www.chess.com/legal',
      source: 'Chess.com',
      sourceUrl: 'https://www.chess.com',
      file: 'background.png',
      url: '/background-assets/bg-light'
    }
  ]
};

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.getBoards.mockResolvedValue(CATALOG);
  mocks.getPreferences.mockResolvedValue({});
  mocks.updatePreferences.mockResolvedValue({});
  setBoardBackground(null);
  setBoardBackgroundInGame(false);
  await loadBoardCatalog();
});

describe('board backdrops', { tags: ['component'] }, () => {
  it('swaps to the in-game artwork while a game or course is open', () => {
    setBoardBackground('bg-c4wi9');
    expect(document.body.dataset.backdrop).toBe('true');
    expect(document.body.style.getPropertyValue('--app-backdrop')).toContain(
      '/background-assets/bg-c4wi9'
    );

    setBoardBackgroundInGame(true);
    expect(document.body.style.getPropertyValue('--app-backdrop')).toContain(
      '/background-assets/bg-c4wi9/game'
    );

    setBoardBackgroundInGame(false);
    expect(document.body.style.getPropertyValue('--app-backdrop')).not.toContain('/game');
  });

  it('keeps the menu artwork for a backdrop with no in-game variant', () => {
    setBoardBackground('bg-light');
    setBoardBackgroundInGame(true);
    expect(document.body.style.getPropertyValue('--app-backdrop')).toContain(
      '/background-assets/bg-light'
    );
    expect(document.body.style.getPropertyValue('--app-backdrop')).not.toContain('/game');
  });

  it('folds the retired in-game id into its theme', async () => {
    mocks.getPreferences.mockResolvedValue({ boardBackgroundId: 'bg-u3kbo' });
    await syncBoardWithAccount();
    expect(localStorage.getItem('chess-mcp:board-background')).toBe('bg-c4wi9');
    expect(document.body.style.getPropertyValue('--app-backdrop')).toContain(
      '/background-assets/bg-c4wi9'
    );
  });
});
