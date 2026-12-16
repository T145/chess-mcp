import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  Color,
  JoinGameResponse,
  PublicGame,
  SwapSeatsResponse
} from '../../src/shared/protocol';
import { publicGame, seat } from '../../test/web/fixtures.js';
import { Games } from '../src/components/Games';
import { getIdentity, saveIdentity } from '../src/lib/player';

/** The body the lobby sends when it takes an open seat. */
interface JoinRequest {
  readonly name: string;
  readonly seat: Color;
}

/**
 * The lobby reads games from the live store and writes joins through the API.
 * Both are boundaries, so both are replaced; the ordering, the button matrix,
 * and the identity updates under test are the component's own logic.
 */
const mocks = vi.hoisted(() => ({
  state: {
    games: {},
    reviews: {},
    courses: {},
    progress: {},
    engine: null,
    connected: true,
    loaded: true,
    coursesLoaded: true
  },
  mergeGame: vi.fn<(game: PublicGame) => void>(),
  joinGame: vi.fn<(id: string, body: JoinRequest) => Promise<JoinGameResponse>>(),
  swapSeats: vi.fn<(id: string, token: string) => Promise<SwapSeatsResponse>>()
}));

vi.mock('../src/lib/live', () => ({
  useLive: () => mocks.state,
  mergeGame: mocks.mergeGame
}));

vi.mock('../src/lib/api', () => ({
  api: { joinGame: mocks.joinGame, swapSeats: mocks.swapSeats }
}));

beforeEach(() => {
  mocks.state.games = {};
  vi.clearAllMocks();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('the games page', { tags: ['component'] }, () => {
  it('invites a first game when none exist', () => {
    const onNewGame = vi.fn<() => void>();
    render(<Games onNewGame={onNewGame} />);

    expect(screen.getByRole('heading', { name: 'No games yet' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Create the first game/u }));
    expect(onNewGame).toHaveBeenCalledTimes(1);
  });

  it('lists the most recently updated game first', () => {
    mocks.state.games = {
      older: publicGame({ id: 'older', updatedAt: 1_000 }),
      newer: publicGame({ id: 'newer', updatedAt: 2_000 })
    };
    render(<Games onNewGame={() => {}} />);

    const cards = screen.getAllByRole('article');
    expect(cards[0]?.textContent).toContain('newer');
    expect(cards[1]?.textContent).toContain('older');
  });

  it('joins an open seat, remembers the token, and opens the game', async () => {
    mocks.state.games = {
      'game-1': publicGame({
        id: 'game-1',
        seats: { white: seat('open', ''), black: seat('human', 'Bob') }
      })
    };
    mocks.joinGame.mockResolvedValue({
      game: publicGame({ id: 'game-1' }),
      seat: 'white',
      token: 'seat-token'
    });
    render(<Games onNewGame={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Join white' }));

    await waitFor(() => {
      expect(mocks.joinGame).toHaveBeenCalledWith('game-1', { name: 'Player', seat: 'white' });
    });
    expect(getIdentity('game-1')).toEqual({ seat: 'white', token: 'seat-token' });
    expect(mocks.mergeGame).toHaveBeenCalledWith(expect.objectContaining({ id: 'game-1' }));
    expect(window.location.pathname).toBe('/game/game-1');
  });

  it('keeps the visitor in the lobby when the join fails', async () => {
    mocks.state.games = { 'game-1': publicGame({ id: 'game-1', seats: { white: seat('open', '') } }) };
    mocks.joinGame.mockRejectedValue(new Error('That seat is taken'));
    render(<Games onNewGame={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Join white' }));

    expect(await screen.findByText('That seat is taken')).toBeTruthy();
    expect(window.location.pathname).toBe('/');
    expect(getIdentity('game-1')).toBeNull();
  });

  it('offers a colour swap only before the first move, to the player holding a seat', async () => {
    saveIdentity('game-1', { seat: 'white', token: 'tok' });
    mocks.state.games = {
      'game-1': publicGame({ id: 'game-1', seats: { white: seat('human', 'Alice') } })
    };
    mocks.swapSeats.mockResolvedValue({ game: publicGame({ id: 'game-1' }), seat: 'black' });
    render(<Games onNewGame={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /Swap colors/u }));

    await waitFor(() => {
      expect(mocks.swapSeats).toHaveBeenCalledWith('game-1', 'tok');
    });
    expect(getIdentity('game-1')).toEqual({ seat: 'black', token: 'tok' });
  });

  it('drops the swap once a move has been played', () => {
    saveIdentity('game-1', { seat: 'white', token: 'tok' });
    mocks.state.games = {
      'game-1': publicGame({
        id: 'game-1',
        moves: [{ san: 'e4', from: 'e2', to: 'e4', color: 'white' }]
      })
    };
    render(<Games onNewGame={() => {}} />);

    expect(screen.queryByRole('button', { name: /Swap colors/u })).toBeNull();
  });

  it('points a finished game at the review instead of a seat', () => {
    mocks.state.games = {
      'game-1': publicGame({
        id: 'game-1',
        status: { phase: 'checkmate', winner: 'white', reason: '' }
      })
    };
    render(<Games onNewGame={() => {}} />);

    expect(screen.getByRole('link', { name: /Review/u }).getAttribute('href')).toBe(
      '/game/game-1'
    );
    expect(screen.queryByRole('button', { name: /^Join/u })).toBeNull();
  });
});
