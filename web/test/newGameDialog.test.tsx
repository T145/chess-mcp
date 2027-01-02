import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AttachCoachRequest, CoachResponse } from '../../src/shared/coach';
import type { CreateGameRequest, CreateGameResponse } from '../../src/shared/protocol';
import { publicGame } from '../../test/web/fixtures.js';
import { NewGameDialog } from '../src/components/NewGameDialog';

const mocks = vi.hoisted(() => ({
  createGame: vi.fn<(body: CreateGameRequest) => Promise<CreateGameResponse>>(),
  attachCoach: vi.fn<(id: string, body: AttachCoachRequest) => Promise<CoachResponse>>(),
  mergeGame: vi.fn<(game: CreateGameResponse['game']) => void>()
}));

vi.mock('../src/lib/api', () => ({
  api: { createGame: mocks.createGame, attachCoach: mocks.attachCoach }
}));
vi.mock('../src/lib/live', () => ({ mergeGame: mocks.mergeGame }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  mocks.createGame.mockResolvedValue({
    game: publicGame({ id: 'llmvsbot' }),
    seat: null,
    token: null
  });
  mocks.attachCoach.mockResolvedValue({ coach: null });
});

describe('the new game dialog', { tags: ['component'] }, () => {
  it('creates an LLM-vs-bot game with the bot on the chosen side', async () => {
    const onClose = vi.fn<() => void>();
    render(<NewGameDialog open account={null} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /LLM vs bot/u }));

    // The creator holds no seat here, so no name or "Play as" choice is asked.
    expect(screen.queryByRole('button', { name: /You move first/u })).toBeNull();

    // Put the engine on White: the open seat is then Black, for the agent.
    fireEvent.click(screen.getByRole('button', { name: /Agent takes Black/u }));
    fireEvent.click(screen.getByRole('button', { name: 'Create game' }));

    await waitFor(() => {
      expect(mocks.createGame).toHaveBeenCalledTimes(1);
    });
    expect(mocks.createGame).toHaveBeenCalledWith({
      name: 'Player',
      color: 'none',
      timeControl: '10+0',
      bot: null,
      bots: [{ presetId: 'maia3', rating: 1500, seat: 'white' }]
    });
    expect(onClose).toHaveBeenCalled();
    expect(window.location.pathname).toBe('/game/llmvsbot');
  });

  it('creates a game from a custom starting FEN', async () => {
    render(<NewGameDialog open account={null} onClose={vi.fn<() => void>()} />);
    const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';

    fireEvent.change(screen.getByLabelText('Starting FEN'), {
      target: { value: '  4k3/8/8/8/8/8/4P3/4K3 w - -  ' }
    });
    expect(screen.queryByText(/not a valid FEN/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create game' }));

    await waitFor(() => {
      expect(mocks.createGame).toHaveBeenCalledTimes(1);
    });
    expect(mocks.createGame).toHaveBeenCalledWith(expect.objectContaining({ fen }));
  });

  it('refuses to submit an invalid starting FEN', () => {
    render(<NewGameDialog open account={null} onClose={vi.fn<() => void>()} />);

    fireEvent.change(screen.getByLabelText('Starting FEN'), { target: { value: 'not a fen' } });

    expect(screen.getByText(/not a valid FEN/u)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create game' })).toHaveProperty('disabled', true);
  });

  it('creates a player-vs-bot game with a coach attached', async () => {
    mocks.createGame.mockResolvedValue({
      game: publicGame({ id: 'coachgame' }),
      seat: 'white',
      token: 'seat-token'
    });
    render(<NewGameDialog open account={null} onClose={vi.fn<() => void>()} />);

    fireEvent.click(screen.getByRole('button', { name: /Play a bot with an LLM coach/u }));
    expect(screen.getByText(/Coach sessions are untimed/u)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'No clock' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Endgame Ed/u }));
    fireEvent.click(screen.getByRole('button', { name: 'Create game' }));

    await waitFor(() => {
      expect(mocks.attachCoach).toHaveBeenCalledTimes(1);
    });
    expect(mocks.createGame).toHaveBeenCalledWith(
      expect.objectContaining({
        color: 'white',
        timeControl: null,
        bot: { presetId: 'maia3', rating: 1500 }
      })
    );
    expect(mocks.attachCoach).toHaveBeenCalledWith('coachgame', {
      personalityId: 'endgame-coach',
      token: 'seat-token'
    });
    expect(mocks.mergeGame).toHaveBeenCalled();
    expect(window.location.pathname).toBe('/game/coachgame');
  });
});
