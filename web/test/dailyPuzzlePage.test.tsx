import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChessComPuzzleResponse,
  DailyPuzzleCalendarResponse,
  PuzzleAttemptResult,
  PuzzleHint,
  PuzzleView
} from '../../src/shared/puzzles';
import { DailyPuzzlePage } from '../src/components/DailyPuzzlePage';

const TODAY = new Date().toISOString().slice(0, 10);

function shiftDate(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

const PREV = shiftDate(TODAY, -1);
const RANDOM_DATE = shiftDate(TODAY, -30);

const DAILY_PUZZLE: PuzzleView = {
  id: `chesscom-daily-${TODAY}`,
  fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
  solverColor: 'white',
  rating: null,
  themes: [],
  openingTags: [],
  gameUrl: null,
  lastMove: null,
  source: 'chesscom',
  popularity: 0,
  plays: 0,
  moveCount: 1,
  title: 'Today in Chess',
  publishedAt: null,
  imageUrl: null,
  sourceUrl: `https://www.chess.com/daily/${TODAY}`
};

function responseFor(puzzle: PuzzleView): ChessComPuzzleResponse {
  return {
    puzzle,
    meta: {
      title: puzzle.title ?? '',
      url: puzzle.sourceUrl,
      publishTime: puzzle.publishedAt,
      imageUrl: null
    }
  };
}

const mocks = vi.hoisted(() => {
  const api = {
    getDailyPuzzle: vi.fn<(options?: unknown) => Promise<ChessComPuzzleResponse>>(),
    getDailyCalendar: vi.fn<() => Promise<DailyPuzzleCalendarResponse>>(),
    getRandomPuzzle: vi.fn<() => Promise<ChessComPuzzleResponse>>(),
    attemptPuzzle: vi.fn<() => Promise<PuzzleAttemptResult>>(),
    puzzleHint: vi.fn<() => Promise<{ hint: PuzzleHint }>>()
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

function solvedResult(): PuzzleAttemptResult {
  return {
    correct: true,
    solved: true,
    step: 1,
    fen: DAILY_PUZZLE.fen,
    lastMove: null,
    message: 'Solved!',
    rating: null,
    stats: null,
    hinted: false
  };
}

beforeEach(() => {
  window.localStorage.clear();
  mocks.api.getDailyPuzzle.mockReset();
  mocks.api.getDailyCalendar.mockReset();
  mocks.api.getRandomPuzzle.mockReset();
  mocks.api.attemptPuzzle.mockReset();
  mocks.api.getDailyPuzzle.mockResolvedValue(responseFor(DAILY_PUZZLE));
  mocks.api.getDailyCalendar.mockResolvedValue({
    days: [
      { date: PREV, title: 'Yesterday in Chess', completed: false },
      { date: TODAY, title: 'Today in Chess', completed: false }
    ]
  });
  mocks.api.attemptPuzzle.mockResolvedValue(solvedResult());
});

describe('DailyPuzzlePage', { tags: ['component'] }, () => {
  it("loads today's puzzle and reveals the calendar with a check mark after solving", async () => {
    render(<DailyPuzzlePage />);

    const title = await screen.findByRole('link', { name: 'Today in Chess' });
    expect(title.getAttribute('href')).toBe(`https://www.chess.com/daily/${TODAY}`);
    expect(mocks.api.getDailyPuzzle).toHaveBeenCalledWith({ date: TODAY });
    expect(screen.queryByRole('region', { name: 'Daily puzzle calendar' })).toBeNull();

    fireEvent.click(screen.getByTestId('board'));

    expect(await screen.findByText('Solved!')).toBeTruthy();
    expect(screen.getByText('Solved ✓')).toBeTruthy();
    const calendar = screen.getByRole('region', { name: 'Daily puzzle calendar' });
    expect(calendar).toBeTruthy();
    expect(screen.getByRole('button', { name: `${TODAY} — completed` })).toBeTruthy();
    expect(screen.getByRole('button', { name: PREV })).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem('chess-mcp:daily-completed') ?? '[]')).toContain(
      TODAY
    );

    // A stored previous day can be opened from the calendar.
    mocks.api.getDailyPuzzle.mockResolvedValue(
      responseFor({
        ...DAILY_PUZZLE,
        id: `chesscom-daily-${PREV}`,
        title: 'Yesterday in Chess',
        sourceUrl: `https://www.chess.com/daily/${PREV}`
      })
    );
    fireEvent.click(screen.getByRole('button', { name: PREV }));
    await waitFor(() => {
      expect(mocks.api.getDailyPuzzle).toHaveBeenLastCalledWith({ date: PREV });
    });
    expect(await screen.findByRole('link', { name: 'Yesterday in Chess' })).toBeTruthy();
    // The calendar stays revealed while moving between days.
    expect(screen.getByRole('region', { name: 'Daily puzzle calendar' })).toBeTruthy();
  });

  it('shows server completion check marks for an account that already solved the day', async () => {
    mocks.api.getDailyCalendar.mockResolvedValue({
      days: [
        { date: PREV, title: 'Yesterday in Chess', completed: true },
        { date: TODAY, title: 'Today in Chess', completed: true }
      ]
    });
    render(<DailyPuzzlePage />);

    expect(await screen.findByText('You solved this daily puzzle.')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Daily puzzle calendar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: `${TODAY} — completed` })).toBeTruthy();
    expect(screen.getByRole('button', { name: `${PREV} — completed` })).toBeTruthy();
  });

  it('loads a random past puzzle and adds its day to the calendar', async () => {
    mocks.api.getRandomPuzzle.mockResolvedValue(
      responseFor({
        ...DAILY_PUZZLE,
        id: `chesscom-daily-${RANDOM_DATE}`,
        title: 'A Past Puzzle',
        sourceUrl: `https://www.chess.com/daily/${RANDOM_DATE}`
      })
    );
    render(<DailyPuzzlePage />);
    await screen.findByRole('link', { name: 'Today in Chess' });

    fireEvent.click(screen.getByRole('button', { name: 'Random past puzzle' }));

    expect(await screen.findByRole('link', { name: 'A Past Puzzle' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Daily puzzle calendar' })).toBeTruthy();
    await waitFor(() => {
      expect(mocks.api.getDailyCalendar.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });
});
