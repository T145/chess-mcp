import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  AttachCoachRequest,
  CoachMessageRequest,
  CoachResponse,
  CoachState
} from '../../src/shared/coach';
import { publicGame } from '../../test/web/fixtures.js';
import { CoachPanel } from '../src/components/CoachPanel';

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
  getCoach: vi.fn<(id: string) => Promise<CoachResponse>>(),
  attachCoach: vi.fn<(id: string, body: AttachCoachRequest) => Promise<CoachResponse>>(),
  removeCoach: vi.fn<(id: string, token?: string) => Promise<CoachResponse>>(),
  sendCoachMessage: vi.fn<(id: string, body: CoachMessageRequest) => Promise<CoachResponse>>(),
  mergeCoach: vi.fn<(gameId: string, coach: CoachState | null) => void>()
}));

vi.mock('../src/lib/live', () => ({
  useLive: () => mocks.state,
  mergeCoach: mocks.mergeCoach
}));

vi.mock('../src/lib/api', () => ({
  api: {
    getCoach: mocks.getCoach,
    attachCoach: mocks.attachCoach,
    removeCoach: mocks.removeCoach,
    sendCoachMessage: mocks.sendCoachMessage
  }
}));

const COACH: CoachState = {
  gameId: 'game-1',
  config: {
    personalityId: 'club-coach',
    name: 'Coach Sam',
    avatar: '🎓',
    tagline: 'Friendly club coach',
    systemPrompt: 'Keep replies short.',
    attachedAt: 1_000
  },
  messages: [{ id: 'm1', role: 'coach', text: 'Welcome to the game.', ply: null, createdAt: 1_001 }]
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.coaches = {};
  mocks.getCoach.mockResolvedValue({ coach: null });
  mocks.attachCoach.mockResolvedValue({ coach: COACH });
  mocks.removeCoach.mockResolvedValue({ coach: null });
  mocks.sendCoachMessage.mockResolvedValue({ coach: COACH });
});

describe('the coach panel', { tags: ['component'] }, () => {
  it('attaches a chosen preset personality with the player seat token', async () => {
    render(<CoachPanel game={publicGame()} token="seat-token" />);

    expect(await screen.findByText('Play coach')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Tactics Tony/u }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach coach' }));

    await waitFor(() => {
      expect(mocks.attachCoach).toHaveBeenCalledWith('game-1', {
        personalityId: 'tactics-coach',
        token: 'seat-token'
      });
    });
    expect(await screen.findByText('Welcome to the game.')).toBeTruthy();
    expect(mocks.mergeCoach).toHaveBeenCalledWith('game-1', COACH);
  });

  it('shows the transcript and sends player chat messages', async () => {
    mocks.getCoach.mockResolvedValue({ coach: COACH });
    mocks.sendCoachMessage.mockResolvedValue({
      coach: {
        ...COACH,
        messages: [
          ...COACH.messages,
          { id: 'm2', role: 'player', text: 'What next?', ply: 0, createdAt: 1_002 }
        ]
      }
    });
    render(<CoachPanel game={publicGame()} token="seat-token" />);

    expect(await screen.findByText('Coach Sam')).toBeTruthy();
    expect(screen.getByText('Welcome to the game.')).toBeTruthy();
    const input = screen.getByLabelText('Message the coach');
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);

    fireEvent.change(input, { target: { value: '  What next?  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(mocks.sendCoachMessage).toHaveBeenCalledWith('game-1', {
        text: 'What next?',
        token: 'seat-token'
      });
    });
    expect(await screen.findByText('What next?')).toBeTruthy();
    expect(input).toHaveProperty('value', '');
  });

  it('removes an attached coach and returns to the personality picker', async () => {
    mocks.getCoach.mockResolvedValue({ coach: COACH });
    render(<CoachPanel game={publicGame()} token="seat-token" />);

    expect(await screen.findByText('Coach Sam')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => {
      expect(mocks.removeCoach).toHaveBeenCalledWith('game-1', 'seat-token');
    });
    expect(await screen.findByText('Play coach')).toBeTruthy();
    expect(mocks.mergeCoach).toHaveBeenCalledWith('game-1', null);
  });

  it('renders live coach updates from the WebSocket store', async () => {
    mocks.state.coaches = { 'game-1': COACH };
    render(<CoachPanel game={publicGame()} token="seat-token" />);

    expect(await screen.findByText('Welcome to the game.')).toBeTruthy();
    expect(screen.getByText('Coach Sam')).toBeTruthy();
  });
});
