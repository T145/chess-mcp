import { describe, expect, it } from 'vitest';

import { BOARD_BACKGROUNDS } from '../src/shared/boardBackgrounds.js';
import {
  ALL_BOARD_THEMES,
  DEFAULT_BOARD_THEME_ID,
  baseBoardCatalog,
  isBackgroundId,
  isBoardThemeId
} from '../src/shared/boardCatalog.js';
import { DROP_BOARDS } from '../src/shared/boardDrops.js';
import { EVENT_BOARDS } from '../src/shared/boardEvents.js';
import { BOARD_THEMES } from '../src/shared/boardThemes.js';

describe('board catalog', { tags: ['integration'] }, () => {
  it('exposes distinct boards and backdrops with provenance', () => {
    expect(BOARD_THEMES.length).toBeGreaterThan(20);
    expect(BOARD_BACKGROUNDS.length).toBeGreaterThan(40);
    expect(new Set(BOARD_THEMES.map((theme) => theme.id)).size).toBe(BOARD_THEMES.length);
    expect(new Set(BOARD_BACKGROUNDS.map((bg) => bg.id)).size).toBe(BOARD_BACKGROUNDS.length);

    // De-duplicated by what is actually rendered, so no two boards share a look.
    const looks = new Set(
      [...BOARD_THEMES, ...EVENT_BOARDS].map(
        (theme) => `${theme.light}${theme.dark}${theme.texture}`
      )
    );
    expect(looks.size).toBe(BOARD_THEMES.length + EVENT_BOARDS.length);

    for (const theme of BOARD_THEMES) {
      expect(theme.light).toMatch(/^#[0-9a-f]{6}$/u);
      expect(theme.dark).toMatch(/^#[0-9a-f]{6}$/u);
      expect(theme.license).toBe('All rights reserved');
    }

    expect(isBoardThemeId(DEFAULT_BOARD_THEME_ID)).toBe(true);
    expect(isBoardThemeId('board-nope')).toBe(false);
    expect(isBackgroundId(BOARD_BACKGROUNDS[0]?.id ?? '')).toBe(true);
    expect(isBackgroundId('bg-trap-door')).toBe(true);
    expect(isBackgroundId('bg-classic')).toBe(true);
    expect(BOARD_BACKGROUNDS.find((background) => background.id === 'bg-trap-door')?.url).toContain(
      'backgrounds/trap_door/background.png'
    );
    expect(BOARD_BACKGROUNDS.find((background) => background.id === 'bg-classic')?.url).toContain(
      'classic.jpeg'
    );

    // Library backdrops live under one CDN folder; Cosmos files as "space".
    const library = BOARD_BACKGROUNDS.filter((background) =>
      (background.url ?? '').includes('/chess-themes/backgrounds/originals/large/')
    );
    expect(library).toHaveLength(29);
    const names = new Map(BOARD_BACKGROUNDS.map((background) => [background.id, background.name]));
    expect(names.get('bg-standard')).toBe('Standard');
    expect(names.get('bg-cosmos')).toBe('Cosmos');
    expect(BOARD_BACKGROUNDS.find((background) => background.id === 'bg-cosmos')?.url).toContain(
      '/space.png'
    );
    expect(BOARD_BACKGROUNDS.find((background) => background.id === 'bg-8-bit')?.name).toBe(
      '8-Bit'
    );
    expect(BOARD_BACKGROUNDS.find((background) => background.id === 'bg-clans')?.url).toContain(
      '/clans.jpg'
    );
    expect(BOARD_BACKGROUNDS.find((background) => background.id === 'bg-royale')?.url).toContain(
      '/royale.jpg'
    );
    expect(names.get('bg-game-room')).toBe('Game Room');
    expect(names.get('bg-collegiate-chess-league-fall')).toBe('Collegiate Chess League Fall');

    // Official Chess.com names replace the drop-month labels.
    expect(names.get('bg-drtgi')).toBe('Glass');
    expect(names.get('bg-6cob7')).toBe('Chess The Musical');
    const family = BOARD_BACKGROUNDS.find((background) => background.id === 'bg-c4wi9');
    expect(family?.name).toBe("Bots - Martin's Family");
    expect(family?.game?.url).toContain('/u3kbo/background.png');
    expect(BOARD_BACKGROUNDS.some((background) => background.id === 'bg-u3kbo')).toBe(false);
    expect(names.get('bg-svz3x')).toBe('CCT Finals 2023');
    expect(names.get('bg-rrjdj')).toBe('Chessable Masters');
    expect(names.get('bg-uhprt')).toBe('Titled Cup 2024');
    expect(names.get('bg-zzqhc')).toBe('BlitzChamps: Maryland');
    expect(names.get('bg-ny2xi')).toBe('FIDE World Rapid');
    expect(names.get('bg-2601n')).toBe('Collegiate Chess League Spring');
    expect(isBackgroundId('bg-u3kbo')).toBe(false);
    expect(isBackgroundId('bg-nope')).toBe(false);
  });

  it('answers with colours only when no assets are installed', () => {
    const catalog = baseBoardCatalog();
    expect(catalog.themes).toHaveLength(ALL_BOARD_THEMES.length);
    expect(catalog.themes.every((theme) => theme.textureUrl === null)).toBe(true);
    expect(catalog.backgrounds).toHaveLength(0);
    expect(catalog.status.phase).toBe('disabled');
  });
});

describe('drop boards', { tags: ['integration'] }, () => {
  it('ships a board render per drop, with sampled square colours', () => {
    expect(DROP_BOARDS.length).toBeGreaterThan(40);
    const named = DROP_BOARDS.map((board) => board.name);
    expect(named).toContain('Endgame Heroes');
    expect(named).toContain('Band Class');
    expect(new Set(DROP_BOARDS.map((board) => board.id)).size).toBe(DROP_BOARDS.length);

    for (const board of DROP_BOARDS) {
      expect(board.texture).toBeNull();
      expect(board.drop?.file).toMatch(/^200\.(png|jpg)$/u);
      expect(board.light).toMatch(/^#[0-9a-f]{6}$/u);
      expect(board.dark).toMatch(/^#[0-9a-f]{6}$/u);
      expect(isBoardThemeId(board.id)).toBe(true);
      expect(
        board.art?.preview === undefined || board.art.preview.endsWith('/square_preview.png')
      ).toBe(true);
      expect(board.art?.board3d === undefined || board.art.board3d.endsWith('/3dboard.jpg')).toBe(
        true
      );
      expect(
        board.art?.coordinates === undefined ||
          board.art.coordinates.endsWith('/3dboardcoordinates.png')
      ).toBe(true);
    }
    expect(DROP_BOARDS.filter((board) => board.art?.preview !== undefined)).toHaveLength(44);
    expect(DROP_BOARDS.filter((board) => board.art?.board3d !== undefined)).toHaveLength(7);
    expect(DROP_BOARDS.filter((board) => board.art?.coordinates !== undefined)).toHaveLength(43);
    const with3d = DROP_BOARDS.find((board) => board.drop?.id === '9rdwe');
    expect(with3d?.art?.preview).toBe(
      'https://assets-themes.chess.com/image/9rdwe/square_preview.png'
    );
    expect(with3d?.art?.board3d).toBe('https://assets-themes.chess.com/image/9rdwe/3dboard.jpg');
    expect(with3d?.art?.coordinates).toBe(
      'https://assets-themes.chess.com/image/9rdwe/3dboardcoordinates.png'
    );
    const woods = DROP_BOARDS.find((board) => board.drop?.id === 'm7969');
    expect(woods?.art?.preview).toBeDefined();
    expect(woods?.art?.coordinates).toBeUndefined();
    // No board id is shared between the two families.
    const classic = new Set(BOARD_THEMES.map((board) => board.id));
    expect(DROP_BOARDS.some((board) => classic.has(board.id))).toBe(false);
  });
});

describe('event boards', { tags: ['integration'] }, () => {
  it('ships the Beast Games board as a named render', () => {
    expect(EVENT_BOARDS).toHaveLength(1);
    const board = EVENT_BOARDS[0];
    expect(board?.id).toBe('board-beast-games');
    expect(board?.name).toBe('Beast Games');
    expect(board?.texture).toBeNull();
    expect(board?.image).toBe('https://assets-themes.chess.com/image/boards/trap_door/200.png');
    expect(board?.art?.preview).toBe(
      'https://assets-themes.chess.com/image/boards/trap_door/square_preview.png'
    );
    expect(board?.art?.board3d).toBeUndefined();
    expect(board?.art?.coordinates).toBeUndefined();
    expect(board?.light).toBe('#dedfe2');
    expect(board?.dark).toBe('#2e2e31');
    expect(isBoardThemeId('board-beast-games')).toBe(true);
  });
});
