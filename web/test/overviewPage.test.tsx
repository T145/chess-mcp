import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { OverviewResponse, PlayerOverview } from '../../src/shared/overview';
import { OverviewPage } from '../src/components/OverviewPage';
import type { StoredAccount } from '../src/lib/account';

const mocks = vi.hoisted(() => ({
  getOverview: vi.fn<(platform?: string, refresh?: boolean) => Promise<OverviewResponse>>()
}));

vi.mock('../src/lib/api', () => ({ api: mocks }));

const OVERVIEW: PlayerOverview = {
  profileId: 'alice',
  platform: 'chesscom',
  username: 'AliceGM',
  name: 'Alice GM',
  avatarUrl: null,
  joinedAt: 1_600_000_000_000,
  ratings: [
    { type: 'blitz', rating: 1450, best: 1500, games: 20, wins: 10, draws: 5, losses: 5 },
    { type: 'rapid', rating: 1520, best: null, games: 8, wins: 3, draws: 2, losses: 3 }
  ],
  totals: { games: 4, wins: 2, draws: 1, losses: 1 },
  winPct: 50,
  recentForm: ['W', 'W', 'D', 'L'],
  openings: [
    { name: 'Italian Game', count: 2, winPct: 100 },
    { name: 'Sicilian Defence', count: 1, winPct: 0 }
  ],
  style: {
    label: 'Tactical attacker',
    tags: ['short games', 'decisive games'],
    description:
      'Plays short, tactical games, wins 50% of recent games, and most often reaches the Italian Game.'
  },
  resultByColor: {
    white: { games: 2, wins: 1, draws: 1, losses: 0, winPct: 50 },
    black: { games: 2, wins: 1, draws: 0, losses: 1, winPct: 50 }
  },
  averageGameLength: 35,
  terminations: [
    { label: 'Checkmate', count: 2 },
    { label: 'Resignation', count: 1 }
  ],
  generatedAt: 999
};

const CHESSCOM_LINK = {
  platform: 'chesscom' as const,
  username: 'AliceGM',
  rating: 1450,
  ratingType: 'blitz',
  avatarUrl: null,
  linkedAt: 1,
  updatedAt: 1
};

const LICHESS_LINK = {
  platform: 'lichess' as const,
  username: 'alice_li',
  rating: 1800,
  ratingType: 'blitz',
  avatarUrl: null,
  linkedAt: 2,
  updatedAt: 2
};

const LINKED: StoredAccount = {
  id: 'alice',
  username: 'alice',
  name: 'Alice',
  imageUrl: null,
  links: [CHESSCOM_LINK]
};

const UNLINKED: StoredAccount = { ...LINKED, links: [] };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOverview.mockResolvedValue({ overview: OVERVIEW });
});

describe('the Player overview page', { tags: ['component'] }, () => {
  it('asks a signed-out visitor to sign in', () => {
    const onOpenAccount = vi.fn<() => void>();
    render(<OverviewPage account={null} onOpenAccount={onOpenAccount} />);

    expect(screen.getByRole('heading', { name: 'Player overview' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sign in to see your overview' })).toBeTruthy();
    expect(mocks.getOverview).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
  });

  it('asks a signed-in account without a linked platform to link one', () => {
    const onOpenAccount = vi.fn<() => void>();
    render(<OverviewPage account={UNLINKED} onOpenAccount={onOpenAccount} />);

    expect(
      screen.getByRole('heading', { name: 'Link a Chess.com or Lichess account' })
    ).toBeTruthy();
    expect(mocks.getOverview).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Open account' }));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
  });

  it('shows the style, ratings, results, and openings of a linked account', async () => {
    render(<OverviewPage account={LINKED} onOpenAccount={vi.fn<() => void>()} />);

    expect(await screen.findByRole('heading', { name: 'Tactical attacker' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Alice GM' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '@AliceGM' })).toBeTruthy();
    expect(screen.getByText('short games')).toBeTruthy();
    expect(screen.getByText('1450')).toBeTruthy();
    expect(screen.getByText('best 1500')).toBeTruthy();
    expect(screen.getByText('Italian Game')).toBeTruthy();
    expect(screen.getByText(/2 games · 100% wins/u)).toBeTruthy();
    expect(screen.getByText('Average game length: 35 moves.')).toBeTruthy();
    expect(screen.getByText('As White')).toBeTruthy();
    expect(screen.getByText('As Black')).toBeTruthy();
    expect(mocks.getOverview).toHaveBeenCalledWith('chesscom');
  });

  it('refreshes through the API and switches between two linked platforms', async () => {
    const both: StoredAccount = {
      ...LINKED,
      links: [CHESSCOM_LINK, LICHESS_LINK]
    };
    render(<OverviewPage account={both} onOpenAccount={vi.fn<() => void>()} />);
    await screen.findByRole('heading', { name: 'Tactical attacker' });

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(mocks.getOverview).toHaveBeenCalledWith('chesscom', true);
    });

    mocks.getOverview.mockResolvedValue({
      overview: { ...OVERVIEW, platform: 'lichess', username: 'alice_li' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lichess' }));

    expect(await screen.findByRole('link', { name: '@alice_li' })).toBeTruthy();
    expect(mocks.getOverview).toHaveBeenCalledWith('lichess');
  });

  it('shows a load error with a retry button', async () => {
    mocks.getOverview.mockRejectedValueOnce(new Error('The platform API answered HTTP 500.'));
    render(<OverviewPage account={LINKED} onOpenAccount={vi.fn<() => void>()} />);

    expect(await screen.findByText('The platform API answered HTTP 500.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'The overview could not be loaded' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'Tactical attacker' })).toBeTruthy();
  });
});
