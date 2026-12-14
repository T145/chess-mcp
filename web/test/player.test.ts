import { beforeEach, describe, expect, it } from 'vitest';

import { getIdentity, getPlayerName, saveIdentity, setPlayerName } from '../src/lib/player';

beforeEach(() => {
  localStorage.clear();
});

describe('the player profile kept in this browser', { tags: ['unit'] }, () => {
  it('defaults to "Player" and saves a trimmed, capped name', () => {
    expect(getPlayerName()).toBe('Player');

    setPlayerName('  Alice  ');
    expect(getPlayerName()).toBe('Alice');

    setPlayerName('x'.repeat(60));
    expect(getPlayerName()).toHaveLength(40);
  });

  it('falls back to the default name when the stored one is blank', () => {
    setPlayerName('   ');

    expect(getPlayerName()).toBe('Player');
  });

  it('round-trips a seat token under the game it belongs to', () => {
    saveIdentity('game-1', { seat: 'black', token: 't1' });
    saveIdentity('game-2', { seat: 'white', token: 't2' });

    expect(getIdentity('game-1')).toEqual({ seat: 'black', token: 't1' });
    expect(getIdentity('game-2')).toEqual({ seat: 'white', token: 't2' });
    expect(getIdentity('game-3')).toBeNull();
  });

  it('ignores a stored identity that is not the shape it saved', () => {
    localStorage.setItem('chess-mcp:player:game-1', '{"seat":"green","token":"t"}');
    localStorage.setItem('chess-mcp:player:game-2', 'not json');

    expect(getIdentity('game-1')).toBeNull();
    expect(getIdentity('game-2')).toBeNull();
  });
});
