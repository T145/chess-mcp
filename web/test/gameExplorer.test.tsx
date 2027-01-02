import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ExplorerPosition, ExplorerResponse } from '../../src/shared/explorer';
import { GameExplorer } from '../src/components/analysis/GameExplorer';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

const mocks = vi.hoisted(() => ({
  getExplorer: vi.fn<(fen: string, source?: 'masters' | 'local') => Promise<ExplorerResponse>>()
}));

vi.mock('../src/lib/api', () => ({
  api: {
    getExplorer: mocks.getExplorer
  }
}));

function position(overrides: Readonly<Partial<ExplorerPosition>> = {}): ExplorerPosition {
  return {
    fen: START_FEN,
    source: 'masters',
    opening: null,
    totalGames: 0,
    moves: [],
    topGames: [],
    ...overrides
  };
}

function response(overrides: Readonly<Partial<ExplorerResponse>> = {}): ExplorerResponse {
  return {
    masters: position({
      opening: { eco: 'A00', name: 'Start position' },
      totalGames: 3_000,
      moves: [
        {
          uci: 'e2e4',
          san: 'e4',
          games: 2_000,
          white: 1_000,
          draws: 600,
          black: 400,
          whitePct: 50,
          drawPct: 30,
          blackPct: 20,
          averageRating: 2400
        }
      ],
      topGames: [
        {
          id: 'g1',
          uci: 'e2e4',
          whiteName: 'Carlsen, M.',
          whiteRating: 2839,
          blackName: 'Nakamura, Hi',
          blackRating: 2816,
          winner: null,
          year: 2025,
          month: '2025-10'
        }
      ]
    }),
    local: position({
      source: 'local',
      totalGames: 1,
      moves: [
        {
          uci: 'd2d4',
          san: 'd4',
          games: 1,
          white: 1,
          draws: 0,
          black: 0,
          whitePct: 100,
          drawPct: 0,
          blackPct: 0,
          averageRating: null
        }
      ]
    }),
    error: null,
    ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getExplorer.mockResolvedValue(response());
});

describe('GameExplorer', { tags: ['component'] }, () => {
  it('shows master and local continuations and plays a clicked move', async () => {
    const onPlayUci = vi.fn<(uci: string) => void>();
    render(<GameExplorer fen={START_FEN} onPlayUci={onPlayUci} />);

    expect(await screen.findByText('Game explorer · masters')).toBeTruthy();
    expect(screen.getByText(/3,000 games/u)).toBeTruthy();
    expect(screen.getByText(/A00 Start position/u)).toBeTruthy();
    expect(screen.getByText(/2,000 games · avg 2400/u)).toBeTruthy();
    expect(screen.getByText('W 50% · D 30% · B 20%')).toBeTruthy();
    expect(screen.getByLabelText('White 50% · draws 30% · Black 20%')).toBeTruthy();
    expect(screen.getByText('Carlsen, M. (2839) vs Nakamura, Hi (2816)')).toBeTruthy();
    expect(screen.getByText('½-½')).toBeTruthy();
    expect(screen.getByText('2025-10')).toBeTruthy();

    const mastersMoves = screen.getByRole('region', { name: 'Master games' });
    fireEvent.click(
      Array.from(mastersMoves.querySelectorAll('button')).find((button) =>
        button.textContent?.includes('2,000 games')
      ) ?? mastersMoves
    );
    expect(onPlayUci).toHaveBeenCalledWith('e2e4');
  });

  it('shows saved-game statistics separately and plays their moves too', async () => {
    const onPlayUci = vi.fn<(uci: string) => void>();
    render(<GameExplorer fen={START_FEN} onPlayUci={onPlayUci} />);

    const local = await screen.findByRole('region', { name: 'My games' });
    expect(local.textContent).toContain('1 saved game');
    expect(local.textContent).toContain('d4');
    const moveButton = Array.from(local.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('1 game')
    );
    if (moveButton === undefined) throw new Error('Expected the local move button');
    fireEvent.click(moveButton);
    expect(onPlayUci).toHaveBeenCalledWith('d2d4');
  });

  it('keeps the local table when the master database fails', async () => {
    mocks.getExplorer.mockResolvedValue(
      response({ masters: null, error: 'The game explorer answered HTTP 503 for a position.' })
    );
    render(<GameExplorer fen={START_FEN} onPlayUci={() => {}} />);

    expect(
      await screen.findByText(
        'Masters database unavailable: The game explorer answered HTTP 503 for a position.'
      )
    ).toBeTruthy();
    expect(screen.getByRole('region', { name: 'My games' }).textContent).toContain('d4');
  });

  it('reports when no game reached the position', async () => {
    mocks.getExplorer.mockResolvedValue({
      masters: position(),
      local: position({ source: 'local' }),
      error: null
    });
    render(<GameExplorer fen={START_FEN} onPlayUci={() => {}} />);

    expect(await screen.findByText('No master games reached this position.')).toBeTruthy();
    expect(screen.getByText('No saved games reached this position.')).toBeTruthy();
  });

  it('shows a loading state, then a request error when the API is unreachable', async () => {
    mocks.getExplorer.mockRejectedValueOnce(new Error('Request failed (500)'));
    render(<GameExplorer fen={START_FEN} onPlayUci={() => {}} />);

    expect(screen.getByText('Loading the game explorer…')).toBeTruthy();
    expect(await screen.findByText('Request failed (500)')).toBeTruthy();
  });

  it('keeps the previous position visible while the next one loads', async () => {
    const pending: { resolve: ((value: ExplorerResponse) => void) | null } = { resolve: null };
    mocks.getExplorer.mockResolvedValueOnce(response()).mockImplementationOnce(
      () =>
        new Promise<ExplorerResponse>((resolve) => {
          pending.resolve = resolve;
        })
    );

    const { rerender } = render(<GameExplorer fen={START_FEN} onPlayUci={() => {}} />);
    expect(await screen.findByText(/2,000 games/u)).toBeTruthy();

    rerender(<GameExplorer fen={AFTER_E4} onPlayUci={() => {}} />);

    expect(screen.getByText('Refreshing explorer…')).toBeTruthy();
    expect(screen.getByText(/2,000 games/u)).toBeTruthy();

    const next = response({
      masters: position({
        fen: AFTER_E4,
        totalGames: 5,
        moves: [
          {
            uci: 'e7e5',
            san: 'e5',
            games: 5,
            white: 2,
            draws: 2,
            black: 1,
            whitePct: 40,
            drawPct: 40,
            blackPct: 20,
            averageRating: 2500
          }
        ]
      }),
      local: position({ source: 'local', fen: AFTER_E4 })
    });
    pending.resolve?.(next);

    await waitFor(() => {
      expect(screen.getAllByText('5 games').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Refreshing explorer…')).toBeNull();
    expect(mocks.getExplorer).toHaveBeenLastCalledWith(AFTER_E4);
  });
});
