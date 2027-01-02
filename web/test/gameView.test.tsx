import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GameClock, PublicGame } from '../../src/shared/protocol';
import { publicGame, record, reviewSummary, seat } from '../../test/web/fixtures.js';
import { GameView } from '../src/components/GameView';

/**
 * The view reads games and reviews from the live store, downloads the review
 * over the API, and draws a chessboard. All three are boundaries, so all three
 * are replaced: what is under test is the view's own composition.
 */
const mocks = vi.hoisted(() => ({
  state: {
    games: {},
    reviews: {},
    coaches: {},
    courses: {},
    progress: {},
    engine: null,
    connected: true,
    loaded: true,
    coursesLoaded: true
  },
  refreshGameMetadata: vi.fn<(id: string) => Promise<{ game: PublicGame }>>(),
  mergeGame: vi.fn<(game: PublicGame) => void>()
}));

vi.mock('../src/lib/live', () => ({
  useLive: () => mocks.state,
  mergeGame: mocks.mergeGame,
  mergeReview: () => {},
  mergeCoach: () => {},
  mergeEngine: () => {},
  mergeCourse: () => {},
  removeGame: () => {}
}));

vi.mock('../src/lib/api', () => ({
  api: {
    getReview: () => Promise.resolve({ review: null }),
    getEngine: () => Promise.resolve({ engine: null }),
    getCoach: () => Promise.resolve({ coach: null }),
    refreshGameMetadata: mocks.refreshGameMetadata
  }
}));

vi.mock('../src/lib/openings', () => ({
  useOpeningBook: () => null,
  loadOpeningsBook: () => Promise.resolve()
}));

vi.mock('../src/components/Board', () => ({
  Board: () => <div data-testid="board" />
}));

const CLOCK: GameClock = {
  category: 'blitz',
  label: '3 + 2',
  baseMs: 180_000,
  incrementMs: 2_000,
  whiteMs: 150_000,
  blackMs: 120_000,
  turn: 'white',
  turnStartedAt: null
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  const game = publicGame({ clock: CLOCK });
  mocks.state.games = { 'game-1': game };
  mocks.state.reviews = { 'game-1': { review: reviewSummary() } };
  mocks.refreshGameMetadata.mockResolvedValue({ game });
});

describe('game view layout', { tags: ['component'] }, () => {
  it('puts a player card on each side of the board, with the clock running', () => {
    render(<GameView gameId="game-1" account={null} />);

    // Both seats are drawn from the same column, so both names must appear.
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.getByTestId('board')).toBeTruthy();
    // The clock chip comes from the header; the banks from the player cards.
    expect(screen.getByText('3 + 2')).toBeTruthy();
    expect(screen.getByText('2:30')).toBeTruthy();
    expect(screen.getByText('2:00')).toBeTruthy();
    // Live games have nothing to backfill from a platform listing.
    expect(mocks.refreshGameMetadata).not.toHaveBeenCalled();
  });

  it('shows the game settings on the info tab', () => {
    render(<GameView gameId="game-1" account={null} />);

    fireEvent.click(screen.getByText('Info'));

    expect(screen.getByText('Game info')).toBeTruthy();
    expect(screen.getByText('Time control')).toBeTruthy();
    // The ply count also labels the tab strip, hence `getAll`.
    expect(screen.getAllByText('0 plies').length).toBeGreaterThan(0);
  });

  it('offers the review tab only once the game is finished', () => {
    const { unmount } = render(<GameView gameId="game-1" account={null} />);
    expect(screen.queryByText('Review')).toBeNull();
    unmount();

    mocks.state.games = {
      'game-1': publicGame({
        seats: { white: seat('human', 'Alice'), black: seat('human', 'Bob') },
        status: { phase: 'checkmate', winner: 'white', reason: 'Checkmate' }
      })
    };
    render(<GameView gameId="game-1" account={null} />);

    expect(screen.getByText('Review')).toBeTruthy();
  });

  it('shows imported ELO ratings in the player cards and the review panel', () => {
    mocks.state.games = {
      'game-1': publicGame({
        seats: { white: seat('human', 'Alice', 2300), black: seat('human', 'Bob', 2450) },
        status: { phase: 'checkmate', winner: 'white', reason: 'checkmate' }
      })
    };
    render(<GameView gameId="game-1" account={null} />);
    fireEvent.click(screen.getByText('Review'));

    // One player card and two review labels (accuracy + quality rows) per side.
    expect(screen.getAllByTitle('2300 rating from the imported game')).toHaveLength(3);
    expect(screen.getAllByTitle('2450 rating from the imported game')).toHaveLength(3);
  });

  it('shows imported clocks on the player cards and steps them with the moves', () => {
    mocks.state.reviews = {};
    mocks.state.games = {
      'game-1': publicGame({
        seats: { white: seat('human', 'Alice', 2300), black: seat('human', 'Bob', 2450) },
        status: { phase: 'resigned', winner: 'white', reason: 'imported result' },
        clock: {
          category: 'blitz',
          label: '3 + 2',
          baseMs: 180_000,
          incrementMs: 2_000,
          whiteMs: 176_000,
          blackMs: 175_000,
          turn: 'black',
          turnStartedAt: null
        },
        moves: [
          { ...record('e4', 'e2', 'e4', 'white'), clocks: { whiteMs: 178_000, blackMs: 180_000 } },
          { ...record('e5', 'e7', 'e5', 'black'), clocks: { whiteMs: 178_000, blackMs: 176_000 } }
        ]
      })
    };
    render(<GameView gameId="game-1" account={null} />);

    // The final position shows the banks recorded after the last move.
    expect(screen.getByLabelText('2:56 remaining')).toBeTruthy();
    expect(screen.getByLabelText('2:55 remaining')).toBeTruthy();

    // Selecting a move shows the clocks as they stood right after that move.
    fireEvent.click(screen.getByRole('button', { name: 'e4' }));
    expect(screen.getByLabelText('2:58 remaining')).toBeTruthy();
    expect(screen.getByLabelText('3:00 remaining')).toBeTruthy();
  });

  it('asks the server to refresh metadata when a finished imported game opens', async () => {
    mocks.state.games = {
      'game-1': publicGame({
        status: { phase: 'resigned', winner: 'white', reason: 'imported result' }
      })
    };
    const refreshed = publicGame({
      status: { phase: 'resigned', winner: 'white', reason: 'imported result' },
      clock: CLOCK,
      seats: { white: seat('human', 'Alice', 2300), black: seat('human', 'Bob', 2450) }
    });
    mocks.refreshGameMetadata.mockResolvedValue({ game: refreshed });

    render(<GameView gameId="game-1" account={null} />);

    await waitFor(() => {
      expect(mocks.refreshGameMetadata).toHaveBeenCalledWith('game-1');
    });
    expect(mocks.mergeGame).toHaveBeenCalledWith(refreshed);
  });
});
