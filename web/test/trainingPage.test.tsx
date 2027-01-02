import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TrainingPlan, TrainingPlanResponse } from '../../src/shared/training';
import type { StoredAccount } from '../src/lib/account';
import { TrainingPage } from '../src/components/TrainingPage';

const mocks = vi.hoisted(() => ({
  getTrainingPlan: vi.fn<(platform?: string, refresh?: boolean) => Promise<TrainingPlanResponse>>()
}));

vi.mock('../src/lib/api', () => ({ api: mocks }));

const PLAN: TrainingPlan = {
  profileId: 'alice',
  platform: 'chesscom',
  username: 'AliceGM',
  generatedAt: 999,
  summary:
    'Alice, this plan builds your tactics & blunder reduction and consistency & game review from your 10 recent games on Chess.com.',
  focusAreas: [
    {
      id: 'tactics',
      title: 'Tactics & blunder reduction',
      reason: 'Your reviews show 4 blunders and 1 miss across 2 reviewed games.',
      priority: 'high',
      activities: [
        {
          title: 'Tactics puzzles',
          description: 'Spend 15 minutes on fork, pin, and mate-in-2 puzzles.',
          href: '/puzzles'
        },
        {
          title: 'Review your blunders',
          description: 'Step through the blunders on the analysis board.',
          href: '/analysis'
        }
      ]
    },
    {
      id: 'consistency',
      title: 'Consistency & game review',
      reason: '2 games reviewed so far — a weekly review habit turns results into progress.',
      priority: 'medium',
      activities: [
        {
          title: 'Review your latest game',
          description: 'Open a finished game and note one lesson.',
          href: '/'
        }
      ]
    }
  ],
  weeklyPlan: [
    {
      day: 'Monday',
      focus: 'Tactics & blunder reduction',
      activity: 'Tactics puzzles',
      minutes: 30,
      href: '/puzzles'
    },
    {
      day: 'Tuesday',
      focus: 'Consistency & game review',
      activity: 'Review your latest game',
      minutes: 25,
      href: '/'
    },
    {
      day: 'Saturday',
      focus: 'Review',
      activity: 'Review this week’s games and note one pattern.',
      minutes: 20,
      href: '/'
    },
    {
      day: 'Sunday',
      focus: 'Rest',
      activity: 'Take a light day: a casual game or no chess at all.',
      minutes: 10
    }
  ],
  milestones: [
    {
      id: 'tactics-puzzles',
      title: 'Solve 20 tactics puzzles without using hints',
      target: '20 puzzles'
    },
    {
      id: 'consistency-review',
      title: 'Review 5 of your finished games',
      target: '5 reviewed games'
    }
  ]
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
  mocks.getTrainingPlan.mockResolvedValue({ plan: PLAN });
});

describe('the Training plan page', { tags: ['component'] }, () => {
  it('asks a signed-out visitor to sign in', () => {
    const onOpenAccount = vi.fn<() => void>();
    render(<TrainingPage account={null} onOpenAccount={onOpenAccount} />);

    expect(screen.getByRole('heading', { name: 'Training plan' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Sign in to build your training plan' })
    ).toBeTruthy();
    expect(mocks.getTrainingPlan).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
  });

  it('asks a signed-in account without a linked platform to link one', () => {
    const onOpenAccount = vi.fn<() => void>();
    render(<TrainingPage account={UNLINKED} onOpenAccount={onOpenAccount} />);

    expect(
      screen.getByRole('heading', { name: 'Link a Chess.com or Lichess account' })
    ).toBeTruthy();
    expect(mocks.getTrainingPlan).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Open account' }));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
  });

  it('renders focus areas, the weekly plan, and milestones', async () => {
    render(<TrainingPage account={LINKED} onOpenAccount={vi.fn<() => void>()} />);

    expect(
      await screen.findByRole('heading', { name: 'Focus for @AliceGM on Chess.com' })
    ).toBeTruthy();
    expect(screen.getByText(PLAN.summary)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Tactics & blunder reduction' })).toBeTruthy();
    expect(screen.getByText('high priority')).toBeTruthy();
    expect(screen.getByText('medium priority')).toBeTruthy();
    expect(screen.getByText('Spend 15 minutes on fork, pin, and mate-in-2 puzzles.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Tactics puzzles' }).getAttribute('href')).toBe(
      '/puzzles'
    );

    expect(screen.getByRole('heading', { name: 'Weekly plan' })).toBeTruthy();
    expect(screen.getByText('Monday')).toBeTruthy();
    expect(screen.getByText('Sunday')).toBeTruthy();
    expect(screen.getByText('30 min')).toBeTruthy();
    expect(screen.getByText('10 min')).toBeTruthy();

    expect(screen.getByRole('heading', { name: 'Milestones' })).toBeTruthy();
    expect(screen.getByText('Solve 20 tactics puzzles without using hints')).toBeTruthy();
    expect(screen.getByText('Target: 20 puzzles')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Player overview' }).getAttribute('href')).toBe(
      '/overview'
    );
    expect(mocks.getTrainingPlan).toHaveBeenCalledWith('chesscom');
  });

  it('refreshes through the API and switches between two linked platforms', async () => {
    const both: StoredAccount = { ...LINKED, links: [CHESSCOM_LINK, LICHESS_LINK] };
    render(<TrainingPage account={both} onOpenAccount={vi.fn<() => void>()} />);
    await screen.findByRole('heading', { name: 'Focus for @AliceGM on Chess.com' });

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(mocks.getTrainingPlan).toHaveBeenCalledWith('chesscom', true);
    });

    mocks.getTrainingPlan.mockResolvedValue({
      plan: { ...PLAN, platform: 'lichess', username: 'alice_li' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lichess' }));

    expect(
      await screen.findByRole('heading', { name: 'Focus for @alice_li on Lichess' })
    ).toBeTruthy();
    expect(mocks.getTrainingPlan).toHaveBeenCalledWith('lichess');
  });

  it('shows a load error with a retry button', async () => {
    mocks.getTrainingPlan.mockRejectedValueOnce(new Error('The platform API answered HTTP 500.'));
    render(<TrainingPage account={LINKED} onOpenAccount={vi.fn<() => void>()} />);

    expect(await screen.findByText('The platform API answered HTTP 500.')).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'The training plan could not be loaded' })
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('heading', { name: 'Focus for @AliceGM on Chess.com' })
    ).toBeTruthy();
  });
});
