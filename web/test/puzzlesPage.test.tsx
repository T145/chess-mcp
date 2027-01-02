import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChessComPuzzleResponse,
  PuzzleAttemptResult,
  PuzzleHint,
  PuzzleHistoryEntry,
  PuzzleRatingResponse,
  PuzzleStats,
  PuzzleStatsResponse,
  PuzzleStatus,
  PuzzleView
} from '../../src/shared/puzzles';
import { PuzzlesPage } from '../src/components/PuzzlesPage';
import type { StoredAccount } from '../src/lib/account';

/**
 * The Puzzles page keeps counters in the browser while signed out and on the
 * server while signed in. The API and the chessboard are the boundaries here, so
 * both are faked; the board is reduced to a button that plays one move.
 */
const STATS_KEY = 'chess-mcp:puzzle-stats';
const HISTORY_KEY = 'chess-mcp:puzzle-history';
const ACCOUNT: StoredAccount = {
  id: 'alice',
  username: 'alice',
  name: 'Alice',
  imageUrl: null,
  links: []
};

const PUZZLE: PuzzleView = {
  id: 'p1',
  fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
  solverColor: 'white',
  rating: 800,
  themes: [],
  openingTags: [],
  gameUrl: null,
  lastMove: null,
  source: 'lichess',
  popularity: 0,
  plays: 0,
  moveCount: 0,
  title: null,
  publishedAt: null,
  imageUrl: null,
  sourceUrl: null
};

const READY: PuzzleStatus = {
  phase: 'ready',
  count: 1,
  source: null,
  error: null,
  progress: null
};

const CHESSCOM_DAILY: ChessComPuzzleResponse = {
  puzzle: {
    ...PUZZLE,
    id: 'chesscom-daily-2027-01-01',
    rating: null,
    source: 'chesscom',
    themes: []
  },
  meta: {
    title: 'The New You',
    url: 'https://www.chess.com/daily/2027-01-01',
    publishTime: 1_798_790_400_000,
    imageUrl: null
  }
};

const mocks = vi.hoisted(() => {
  const api = {
    getPuzzles: vi.fn<() => Promise<{ puzzles: PuzzleStatus }>>(),
    nextPuzzle: vi.fn<() => Promise<{ puzzle: PuzzleView | null }>>(),
    attemptPuzzle: vi.fn<() => Promise<PuzzleAttemptResult>>(),
    puzzleHint: vi.fn<() => Promise<{ hint: PuzzleHint }>>(),
    getDailyPuzzle: vi.fn<(options?: unknown) => Promise<ChessComPuzzleResponse>>(),
    getRandomPuzzle: vi.fn<() => Promise<ChessComPuzzleResponse>>(),
    getPuzzleRating: vi.fn<() => Promise<PuzzleRatingResponse>>(),
    getPuzzleStats: vi.fn<() => Promise<PuzzleStatsResponse>>(),
    adoptPuzzleStats: vi.fn<(stats: PuzzleStats) => Promise<PuzzleStatsResponse>>(),
    resetPuzzleStats: vi.fn<() => Promise<PuzzleStatsResponse>>(),
    getPuzzleHistory: vi.fn<() => Promise<{ history: PuzzleHistoryEntry[] }>>(),
    clearPuzzleHistory: vi.fn<() => Promise<{ history: PuzzleHistoryEntry[] }>>()
  };
  return { api };
});

vi.mock('../src/lib/api', () => ({ api: mocks.api }));

vi.mock('../src/components/Board', () => ({
  Board: ({ canMove, onMove }: Readonly<{ canMove: boolean; onMove: (move: unknown) => void }>) => (
    <button
      type="button"
      data-testid="board"
      disabled={!canMove}
      onClick={() => {
        onMove({ from: 'a1', to: 'a8' });
      }}
    >
      Play a move
    </button>
  )
}));

function storedStats(): PuzzleStats | null {
  const raw = window.localStorage.getItem(STATS_KEY);
  return raw ? (JSON.parse(raw) as PuzzleStats) : null;
}

function saveLocalStats(stats: PuzzleStats): void {
  window.localStorage.setItem(STATS_KEY, JSON.stringify(stats));
}

function statValue(label: string): string | null {
  for (const element of screen.getAllByText(label)) {
    const value = element.previousElementSibling?.textContent ?? null;
    if (value !== null) return value;
  }
  return null;
}

function attemptResult(stats: PuzzleStats | null): PuzzleAttemptResult {
  return {
    correct: true,
    solved: true,
    step: 1,
    fen: PUZZLE.fen,
    lastMove: null,
    message: 'Solved!',
    rating: null,
    stats,
    hinted: false
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.api.getPuzzles.mockResolvedValue({ puzzles: READY });
  mocks.api.nextPuzzle.mockResolvedValue({ puzzle: PUZZLE });
  mocks.api.getPuzzleRating.mockResolvedValue({ rating: { rating: 1200, games: 2 } });
  mocks.api.getPuzzleStats.mockResolvedValue({ stats: null });
  mocks.api.adoptPuzzleStats.mockResolvedValue({ stats: null });
  mocks.api.attemptPuzzle.mockResolvedValue(attemptResult(null));
  mocks.api.puzzleHint.mockResolvedValue({
    hint: {
      step: 0,
      level: 1,
      text: 'Move the rook on a1. Look for a checkmate in one.',
      from: 'a1'
    }
  });
  mocks.api.getDailyPuzzle.mockResolvedValue(CHESSCOM_DAILY);
  mocks.api.getRandomPuzzle.mockResolvedValue({
    ...CHESSCOM_DAILY,
    puzzle: { ...CHESSCOM_DAILY.puzzle, id: 'chesscom-daily-2013-07-08' },
    meta: { ...CHESSCOM_DAILY.meta, title: 'The Right Pieces At The Right Time' }
  });
  mocks.api.resetPuzzleStats.mockResolvedValue({
    stats: { solved: 0, attempted: 0, streak: 0, bestStreak: 0 }
  });
  mocks.api.getPuzzleHistory.mockResolvedValue({ history: [] });
  mocks.api.clearPuzzleHistory.mockResolvedValue({ history: [] });
});

describe('puzzle counters', { tags: ['component'] }, () => {
  it('shows the signed-in account the counters stored on the server', async () => {
    saveLocalStats({ solved: 9, attempted: 10, streak: 0, bestStreak: 9 });
    mocks.api.getPuzzleStats.mockResolvedValue({
      stats: { solved: 2, attempted: 3, streak: 1, bestStreak: 2 }
    });

    render(<PuzzlesPage account={ACCOUNT} />);

    await waitFor(() => {
      expect(statValue('Solved')).toBe('2');
    });
    expect(statValue('Attempted')).toBe('3');
    expect(statValue('Streak')).toBe('1');
    expect(statValue('Best')).toBe('2');
    // The account's counters become the browser's mirror for a later sign-out.
    expect(storedStats()).toEqual({ solved: 2, attempted: 3, streak: 1, bestStreak: 2 });
    expect(mocks.api.adoptPuzzleStats).not.toHaveBeenCalled();
  });

  it('seeds a fresh account from the browser counters already on this machine', async () => {
    const local: PuzzleStats = { solved: 4, attempted: 6, streak: 2, bestStreak: 3 };
    saveLocalStats(local);
    mocks.api.getPuzzleStats.mockResolvedValue({ stats: null });
    mocks.api.adoptPuzzleStats.mockResolvedValue({ stats: local });

    render(<PuzzlesPage account={ACCOUNT} />);

    await waitFor(() => {
      expect(statValue('Solved')).toBe('4');
    });
    expect(mocks.api.adoptPuzzleStats).toHaveBeenCalledWith(local);
    expect(statValue('Attempted')).toBe('6');
    expect(statValue('Streak')).toBe('2');
    expect(statValue('Best')).toBe('3');
  });

  it('shows the counters an attempt returns for a signed-in solver', async () => {
    mocks.api.attemptPuzzle.mockResolvedValue(
      attemptResult({ solved: 1, attempted: 1, streak: 1, bestStreak: 1 })
    );

    render(<PuzzlesPage account={ACCOUNT} />);
    fireEvent.click(await screen.findByTestId('board'));

    await waitFor(() => {
      expect(statValue('Solved')).toBe('1');
    });
    expect(statValue('Attempted')).toBe('1');
    expect(statValue('Streak')).toBe('1');
    expect(statValue('Best')).toBe('1');
    expect(storedStats()).toEqual({ solved: 1, attempted: 1, streak: 1, bestStreak: 1 });
  });

  it('clears the signed-in account counters on the server when reset', async () => {
    mocks.api.getPuzzleStats.mockResolvedValue({
      stats: { solved: 2, attempted: 3, streak: 1, bestStreak: 2 }
    });

    render(<PuzzlesPage account={ACCOUNT} />);
    await waitFor(() => {
      expect(statValue('Solved')).toBe('2');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset stats' }));

    await waitFor(() => {
      expect(mocks.api.resetPuzzleStats).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(statValue('Solved')).toBe('0');
    });
    expect(storedStats()).toEqual({ solved: 0, attempted: 0, streak: 0, bestStreak: 0 });
  });

  it('keeps counting in the browser while signed out and never calls the server', async () => {
    saveLocalStats({ solved: 1, attempted: 2, streak: 0, bestStreak: 1 });
    mocks.api.attemptPuzzle.mockResolvedValue(attemptResult(null));

    render(<PuzzlesPage account={null} />);
    await waitFor(() => {
      expect(statValue('Solved')).toBe('1');
    });
    expect(mocks.api.getPuzzleStats).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByTestId('board'));
    await waitFor(() => {
      expect(statValue('Solved')).toBe('2');
    });
    expect(statValue('Attempted')).toBe('3');
    expect(statValue('Streak')).toBe('1');
    expect(statValue('Best')).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'Reset stats' }));
    await waitFor(() => {
      expect(statValue('Solved')).toBe('0');
    });
    expect(storedStats()).toEqual({ solved: 0, attempted: 0, streak: 0, bestStreak: 0 });
    expect(mocks.api.resetPuzzleStats).not.toHaveBeenCalled();
  });

  it('asks the server for a hint and shows the penalty note', async () => {
    render(<PuzzlesPage account={ACCOUNT} />);
    await screen.findByTestId('board');

    fireEvent.click(screen.getByRole('button', { name: 'Hint' }));

    await waitFor(() => {
      expect(screen.getByText(/Move the rook on a1/u)).toBeTruthy();
    });
    expect(mocks.api.puzzleHint).toHaveBeenCalledWith('p1', 0);
  });

  it('links to the Daily Puzzle page instead of loading it inline', async () => {
    render(<PuzzlesPage account={null} />);
    await screen.findByTestId('board');

    const link = screen.getByRole('link', { name: 'Daily puzzle' });
    expect(link.getAttribute('href')).toBe('/puzzles/daily');
    expect(mocks.api.getDailyPuzzle).not.toHaveBeenCalled();
  });

  it('shows a Chess.com puzzle served from the pool with its title and source link', async () => {
    mocks.api.nextPuzzle.mockResolvedValue({
      puzzle: {
        ...PUZZLE,
        id: 'chesscom-daily-2027-01-01',
        rating: null,
        source: 'chesscom',
        title: 'The New You',
        sourceUrl: 'https://www.chess.com/daily/2027-01-01'
      }
    });
    render(<PuzzlesPage account={null} />);

    const link = await screen.findByRole('link', { name: 'The New You' });
    expect(link.getAttribute('href')).toBe('https://www.chess.com/daily/2027-01-01');
    expect(screen.getByText('Chess.com puzzle')).toBeTruthy();
    expect(screen.queryByText('800 rated')).toBeNull();

    fireEvent.click(screen.getByTestId('board'));
    await waitFor(() => {
      expect(mocks.api.attemptPuzzle).toHaveBeenCalledWith('chesscom-daily-2027-01-01', {
        move: 'a1a8',
        step: 0
      });
    });
  });

  it('loads a random Chess.com puzzle and resets the hint', async () => {
    render(<PuzzlesPage account={null} />);
    await screen.findByTestId('board');

    fireEvent.click(screen.getByRole('button', { name: 'Hint' }));
    await screen.findByText(/Move the rook on a1/u);
    fireEvent.click(screen.getByRole('button', { name: 'Random puzzle' }));

    await screen.findByRole('link', { name: 'The Right Pieces At The Right Time' });
    expect(mocks.api.getRandomPuzzle).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Move the rook on a1/u)).toBeNull();
  });

  it('shows per-puzzle metadata: moves, plays, popularity, and opening tags', async () => {
    mocks.api.nextPuzzle.mockResolvedValue({
      puzzle: {
        ...PUZZLE,
        popularity: 83,
        plays: 1234,
        moveCount: 3,
        openingTags: ['Italian_Game', 'Italian_Game_Classical_Variation']
      }
    });

    render(<PuzzlesPage account={null} />);

    await screen.findByText('3 moves');
    expect(screen.getByText(/1,234 plays/u)).toBeTruthy();
    expect(screen.getByText(/popularity 83/u)).toBeTruthy();
    expect(screen.getByText('Italian Game')).toBeTruthy();
    expect(screen.getByText('Italian Game Classical Variation')).toBeTruthy();
  });

  it('keeps signed-out attempt history in the browser and clears it', async () => {
    const entry: PuzzleHistoryEntry = {
      id: 1,
      puzzleId: 'p1',
      puzzleRating: 800,
      themes: ['fork'],
      solved: true,
      score: 1,
      steps: 2,
      hints: 0,
      ratingDelta: null,
      createdAt: 1_700_000_000_000
    };
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify([entry]));
    mocks.api.nextPuzzle.mockResolvedValue({
      puzzle: { ...PUZZLE, moveCount: 2, themes: ['fork'] }
    });

    render(<PuzzlesPage account={null} />);
    await screen.findByTestId('board');
    expect(screen.getByText('Recent attempts')).toBeTruthy();
    expect(screen.getByText(/800 rated · fork/u)).toBeTruthy();
    expect(screen.getByText(/2 moves · score 100%/u)).toBeTruthy();

    fireEvent.click(screen.getByTestId('board'));
    await waitFor(() => {
      const stored = JSON.parse(
        window.localStorage.getItem(HISTORY_KEY) ?? '[]'
      ) as PuzzleHistoryEntry[];
      expect(stored).toHaveLength(2);
      expect(stored[0]).toMatchObject({
        puzzleId: 'p1',
        solved: true,
        score: 1,
        steps: 2,
        themes: ['fork']
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    await waitFor(() => {
      expect(screen.getByText('No attempts yet.')).toBeTruthy();
    });
    expect(JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? 'null')).toEqual([]);
    expect(mocks.api.getPuzzleHistory).not.toHaveBeenCalled();
  });

  it('loads signed-in history from the server and refreshes after an attempt', async () => {
    const entry: PuzzleHistoryEntry = {
      id: 7,
      puzzleId: 'p1',
      puzzleRating: 1760,
      themes: ['mateIn2'],
      solved: false,
      score: 0.5,
      steps: 1,
      hints: 1,
      ratingDelta: -10,
      createdAt: 1_700_000_000_000
    };
    mocks.api.getPuzzleHistory.mockResolvedValue({ history: [entry] });

    render(<PuzzlesPage account={ACCOUNT} />);
    expect(await screen.findByText(/1760 rated · mateIn2/u)).toBeTruthy();
    expect(screen.getByText(/1 move · score 50% · 1 hint/u)).toBeTruthy();
    expect(mocks.api.getPuzzleHistory).toHaveBeenCalledTimes(1);
    const board = await screen.findByTestId('board');

    fireEvent.click(board);
    await waitFor(() => {
      expect(mocks.api.getPuzzleHistory).toHaveBeenCalledTimes(2);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    await waitFor(() => {
      expect(mocks.api.clearPuzzleHistory).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByText('No attempts yet.')).toBeTruthy();
    });
  });
});
