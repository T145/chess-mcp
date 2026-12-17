import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StoredAccount } from '../../web/src/lib/account.js';
import {
  drawSeatFor,
  fenAtPly,
  opposite,
  seatIdentity,
  statusHint
} from '../../web/src/lib/gameView.js';
import { E4_E5_NF3_FEN, publicGame, record } from './fixtures.js';

/** A fresh localStorage per test: the helpers read it, so leaking is failure. */
function stubStorage(entries: Readonly<Record<string, string>> = {}): void {
  const values = new Map(Object.entries(entries));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    }
  });
}

const played = publicGame({
  fen: E4_E5_NF3_FEN,
  moves: [
    record('e4', 'e2', 'e4', 'white'),
    record('e5', 'e7', 'e5', 'black'),
    record('Nf3', 'g1', 'f3', 'white')
  ]
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A stored account, as the browser keeps it after signing in. */
function storedAccount(id: string): StoredAccount {
  return { id, username: 'alice', name: 'Alice', imageUrl: null, links: [] };
}

describe('board positions by ply', { tags: ['unit'] }, () => {
  it('rewinds to the start, replays one ply at a time, and clamps to the live position', () => {
    expect(fenAtPly(played, 0)).toBe(publicGame().initialFen);
    expect(fenAtPly(played, 1)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    expect(fenAtPly(played, 2)).toBe(
      'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    );
    // Past the last move the game's own FEN wins, so a stale move list cannot
    // rewind a finished board.
    expect(fenAtPly(played, played.moves.length)).toBe(played.fen);
    expect(fenAtPly(played, 99)).toBe(played.fen);
  });

  it('rewinds from a non-standard starting position', () => {
    const endgameFen = '8/8/8/8/8/8/6k1/4K2R w K - 0 1';
    const game = publicGame({ initialFen: endgameFen, fen: '8/8/8/8/8/8/6k1/5RK1 b - - 1 1' });
    expect(fenAtPly(game, 0)).toBe(endgameFen);
  });
});

describe('seat helpers', { tags: ['unit'] }, () => {
  it('turns the board around and back', () => {
    expect(opposite('white')).toBe('black');
    expect(opposite('black')).toBe('white');
  });

  it('offers a draw for the side to move, and answers for the other side', () => {
    expect(drawSeatFor('white', null, true, 'offer')).toBe('white');
    // An offer was made by Black, so White is the side that answers it.
    expect(drawSeatFor('white', 'black', true, 'accept')).toBe('white');
    expect(drawSeatFor('white', null, true, 'accept')).toBeUndefined();
    // A seated game takes its draw through the seat token, not an action.
    expect(drawSeatFor('white', 'black', false, 'accept')).toBeUndefined();
  });

  it('picks the hint for each viewer and phase', () => {
    const finished = publicGame({
      status: { phase: 'checkmate', winner: 'white', reason: '' }
    });

    expect(statusHint(finished, false, true, 'White wins', false)).toBe('White wins');
    expect(statusHint(finished, false, true, null, false)).toBe('Game over');
    expect(statusHint(publicGame(), true, false, null, false)).toBe('Hotseat: move either side');
    expect(statusHint(publicGame(), false, false, null, true)).toBe('Spectating live');
    expect(statusHint(publicGame(), false, true, null, false)).toBe('Your move');
    expect(statusHint(publicGame(), false, false, null, false)).toBe('Waiting for the opponent');
  });
});

describe('this browser seat', { tags: ['unit'] }, () => {
  it('prefers the identity saved when this browser joined', () => {
    stubStorage({ 'chess-mcp:player:game-1': JSON.stringify({ seat: 'black', token: 't1' }) });

    expect(seatIdentity(publicGame(), 'game-1', storedAccount('profile-1'))).toEqual({
      seat: 'black',
      token: 't1'
    });
  });

  it('falls back to the signed-in account that holds a seat', () => {
    stubStorage();
    const game = publicGame({
      seats: { white: { kind: 'human', name: 'Alice', profileId: 'p1' } }
    });

    // Account seats authenticate with the session cookie, so the token is empty.
    expect(seatIdentity(game, 'game-1', storedAccount('p1'))).toEqual({
      seat: 'white',
      token: ''
    });
    expect(seatIdentity(game, 'game-1', storedAccount('p2'))).toBeNull();
  });

  it('returns null when this browser has no seat and no account', () => {
    stubStorage();
    expect(seatIdentity(publicGame(), 'game-1', null)).toBeNull();
  });

  it('ignores a stored identity that no longer matches the shape', () => {
    stubStorage({ 'chess-mcp:player:game-1': '{"seat":"green"}' });
    expect(seatIdentity(publicGame(), 'game-1', null)).toBeNull();
  });
});
