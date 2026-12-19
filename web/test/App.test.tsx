import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionResponse } from '../../src/shared/protocol';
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

vi.mock('../src/lib/live', () => ({
  useLive: () => mocks.state,
  startLive: mocks.startLive,
  refreshCourses: mocks.refreshCourses
}));

vi.mock('../src/lib/api', () => ({
  api: { getSession: mocks.getSession, getPuzzles: mocks.getPuzzles }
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

  it('pins the course page to the viewport on desktop so the board cannot scroll the page', async () => {
    window.history.replaceState(null, '', '/course/abcdef12');
    const { container } = render(<App />);

    expect(await screen.findByRole('heading', { name: 'Course not found' })).toBeTruthy();
    const shell = container.firstElementChild;
    expect(shell?.className).toContain('lg:h-dvh');
    expect(shell?.className).toContain('lg:overflow-hidden');
    expect(screen.getByRole('main').className).toContain('lg:overflow-hidden');
  });
});
