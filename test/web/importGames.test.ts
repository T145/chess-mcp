import { describe, expect, it } from 'vitest';

import { platformGame } from './fixtures.js';
import {
  favoriteKey,
  filterImportGames,
  formatPlayedAt,
  formatRatingDiff,
  matchesImportSearch,
  outcomeFor,
  playerColorOf,
  readFavoriteGames,
  resultBadgeColor,
  saveFavoriteGames,
  scoreFor,
  timeClassLabel
} from '../../web/src/lib/importGames.js';

describe('import menu helpers', { tags: ['unit'] }, () => {
  it('scores both sides and names each seat outcome', () => {
    expect(scoreFor('1-0', 'white')).toBe('1');
    expect(scoreFor('1-0', 'black')).toBe('0');
    expect(scoreFor('0-1', 'white')).toBe('0');
    expect(scoreFor('0-1', 'black')).toBe('1');
    expect(scoreFor('1/2-1/2', 'white')).toBe('½');
    expect(scoreFor('1/2-1/2', 'black')).toBe('½');

    expect(outcomeFor('1-0', 'white')).toBe('win');
    expect(outcomeFor('1-0', 'black')).toBe('loss');
    expect(outcomeFor('1/2-1/2', 'black')).toBe('draw');
  });

  it('badges the linked account seat, falling back to the winner', () => {
    expect(resultBadgeColor('1-0', 'black')).toBe('black');
    expect(resultBadgeColor('1-0', null)).toBe('white');
    expect(resultBadgeColor('0-1', null)).toBe('black');
    expect(resultBadgeColor('1/2-1/2', null)).toBeNull();
  });

  it('matches the linked platform username to a seat regardless of case', () => {
    const game = platformGame();
    expect(playerColorOf(game, 'drnykterstein')).toBe('black');
    expect(playerColorOf(game, ' ALICE ')).toBe('white');
    expect(playerColorOf(game, 'Bob')).toBeNull();
    expect(playerColorOf(game, null)).toBeNull();
    expect(playerColorOf(game, '   ')).toBeNull();
  });

  it('formats the time class, date, and rating change for the row', () => {
    expect(timeClassLabel('blitz')).toBe('Blitz');
    expect(timeClassLabel(' classical ')).toBe('Classical');
    expect(timeClassLabel(null)).toBe('Game');
    expect(timeClassLabel('')).toBe('Game');

    expect(formatRatingDiff(8)).toBe('+8');
    expect(formatRatingDiff(-8)).toBe('-8');
    expect(formatRatingDiff(0)).toBe('0');

    expect(formatPlayedAt(null)).toBe('Unknown date');
    expect(formatPlayedAt(1_767_355_200_000)).toContain('2026');
  });

  it('searches players, openings, endings, ratings, and platform', () => {
    const game = platformGame();
    expect(matchesImportSearch(game, '')).toBe(true);
    expect(matchesImportSearch(game, 'alice')).toBe(true);
    expect(matchesImportSearch(game, "king's pawn")).toBe(true);
    expect(matchesImportSearch(game, 'resignation')).toBe(true);
    expect(matchesImportSearch(game, '3195')).toBe(true);
    expect(matchesImportSearch(game, 'lichess')).toBe(true);
    expect(matchesImportSearch(game, 'caro-kann')).toBe(false);
  });

  it('filters by import state and favorites, then orders by date', () => {
    const latest = platformGame({ id: 'latest', playedAt: 3_000 });
    const middle = platformGame({ id: 'middle', playedAt: 2_000, importedGameId: 'local-1' });
    const oldest = platformGame({ id: 'oldest', playedAt: 1_000 });
    const undated = platformGame({ id: 'undated', playedAt: null });
    const favorites = new Set([favoriteKey('lichess', 'oldest')]);
    const base = { query: '', favorites };

    const ids = (
      games: readonly ReturnType<typeof platformGame>[],
      filter: 'all' | 'available' | 'imported' | 'favorites',
      sort: 'latest' | 'oldest' = 'latest'
    ): string[] => filterImportGames(games, { ...base, filter, sort }).map((game) => game.id);

    const games = [oldest, undated, middle, latest];
    expect(ids(games, 'all')).toEqual(['latest', 'middle', 'oldest', 'undated']);
    expect(ids(games, 'all', 'oldest')).toEqual(['oldest', 'middle', 'latest', 'undated']);
    expect(ids(games, 'available')).toEqual(['latest', 'oldest', 'undated']);
    expect(ids(games, 'imported')).toEqual(['middle']);
    expect(ids(games, 'favorites')).toEqual(['oldest']);

    expect(
      filterImportGames(games, { ...base, filter: 'all', sort: 'latest', query: 'nobody' })
    ).toEqual([]);
    const byOpening = filterImportGames(games, {
      ...base,
      filter: 'all',
      sort: 'latest',
      query: "king's pawn"
    });
    expect(byOpening).toHaveLength(4);
  });

  it('treats favorites as empty without a browser storage', () => {
    expect([...readFavoriteGames()]).toEqual([]);
    expect(() => {
      saveFavoriteGames(new Set(['lichess:remote-1']));
    }).not.toThrow();
  });
});
