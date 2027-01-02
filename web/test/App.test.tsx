import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EngineStatus, SessionResponse } from '../../src/shared/protocol';
import type { PuzzleStatus } from '../../src/shared/puzzles';
import { App } from '../src/App';

/**
 * The live store and the API are boundaries, so both are faked; the test is
 * about which page the shell picks for a path and how that page arrives.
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
  startLive: vi.fn<() => void>(),
  refreshCourses: vi.fn<() => void>(),
  getSession: vi.fn<() => Promise<SessionResponse>>(),
  getPuzzles: vi.fn<() => Promise<{ puzzles: PuzzleStatus }>>()
}));

const boardMocks = vi.hoisted(() => ({
  setBoardBackgroundInGame: vi.fn<(active: boolean) => void>(),
  syncBoardWithAccount: vi.fn<() => Promise<void>>()
}));

vi.mock('../src/lib/boardThemes', () => ({
  setBoardBackgroundInGame: boardMocks.setBoardBackgroundInGame,
  syncBoardWithAccount: boardMocks.syncBoardWithAccount
}));

vi.mock('../src/lib/live', () => ({
  useLive: () => mocks.state,
  startLive: mocks.startLive,
  refreshCourses: mocks.refreshCourses,
  mergeEngine: vi.fn<(engine: EngineStatus) => void>()
}));

vi.mock('../src/lib/api', () => ({
  api: { getSession: mocks.getSession, getPuzzles: mocks.getPuzzles }
}));

vi.mock('../src/lib/openings', () => ({
  useOpeningBook: () => null,
  loadOpeningsBook: () => Promise.resolve()
}));

vi.mock('../src/components/Board', () => ({
  Board: () => <div data-testid="board" />
}));

vi.mock('../src/components/MiniBoard', () => ({
  MiniBoard: () => <div data-testid="mini-board" />
}));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.getSession.mockResolvedValue({ profile: null });
  mocks.getPuzzles.mockResolvedValue({
    puzzles: { phase: 'disabled', count: 0, source: null, error: null, progress: null }
  });
});

describe('the app shell', { tags: ['component'] }, () => {
  it('renders the lobby with the shell on the landing page', async () => {
    window.history.replaceState(null, '', '/');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'No games yet' })).toBeTruthy();
    expect(mocks.startLive).toHaveBeenCalledTimes(1);
  });

  it('renders a lazily loaded page inside the same shell', async () => {
    window.history.replaceState(null, '', '/puzzles');
    render(<App />);

    // The page arrives as its own chunk; the sidebar never leaves the shell.
    expect(await screen.findByRole('heading', { name: 'Puzzles' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Games' })).toBeTruthy();
  });

  it('opens the analysis board from the sidebar menu and pins it to the viewport', async () => {
    window.history.replaceState(null, '', '/');
    const { container } = render(<App />);
    await screen.findByRole('heading', { name: 'No games yet' });

    fireEvent.click(screen.getByRole('link', { name: 'Analysis' }));

    expect(await screen.findByRole('heading', { name: 'Analysis' })).toBeTruthy();
    expect(window.location.pathname).toBe('/analysis');
    expect(screen.getByRole('link', { name: 'Analysis' }).getAttribute('aria-current')).toBe(
      'page'
    );
    expect(container.firstElementChild?.className).toContain('h-dvh');
    expect(screen.getByRole('main').className).toContain('overflow-hidden');
  });

  it('pins the course page to the viewport at every width so swiping cannot scroll the page', async () => {
    window.history.replaceState(null, '', '/course/abcdef12');
    const { container } = render(<App />);

    expect(await screen.findByRole('heading', { name: 'Course not found' })).toBeTruthy();
    const shell = container.firstElementChild;
    expect(shell?.className).toContain('h-dvh');
    expect(shell?.className).toContain('overflow-hidden');
    expect(screen.getByRole('main').className).toContain('overflow-hidden');
  });

  it('switches the backdrop to its in-game artwork when a game or course opens', async () => {
    window.history.replaceState(null, '', '/');
    const { unmount } = render(<App />);
    expect(boardMocks.setBoardBackgroundInGame).toHaveBeenLastCalledWith(false);
    unmount();

    window.history.replaceState(null, '', '/course/abcdef12');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Course not found' })).toBeTruthy();
    expect(boardMocks.setBoardBackgroundInGame).toHaveBeenLastCalledWith(true);
  });

  it('opens the Learn page from the sidebar', async () => {
    window.history.replaceState(null, '', '/');
    render(<App />);
    await screen.findByRole('heading', { name: 'No games yet' });

    fireEvent.click(screen.getByRole('link', { name: 'Learn' }));

    expect(await screen.findByRole('heading', { name: 'Learn' })).toBeTruthy();
    expect(window.location.pathname).toBe('/learn');
    expect(screen.getByRole('link', { name: 'Learn' }).getAttribute('aria-current')).toBe('page');
  });

  it('opens the Player overview page from the sidebar', async () => {
    window.history.replaceState(null, '', '/');
    render(<App />);
    await screen.findByRole('heading', { name: 'No games yet' });

    fireEvent.click(screen.getByRole('link', { name: 'Player' }));

    expect(await screen.findByRole('heading', { name: 'Player overview' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sign in to see your overview' })).toBeTruthy();
    expect(window.location.pathname).toBe('/overview');
  });

  it('opens the Training plan page from the sidebar', async () => {
    window.history.replaceState(null, '', '/');
    render(<App />);
    await screen.findByRole('heading', { name: 'No games yet' });

    fireEvent.click(screen.getByRole('link', { name: 'Training' }));

    expect(await screen.findByRole('heading', { name: 'Training plan' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Sign in to build your training plan' })
    ).toBeTruthy();
    expect(window.location.pathname).toBe('/training');
  });
});
