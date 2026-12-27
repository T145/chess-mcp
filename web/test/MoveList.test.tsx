import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { publicGame, record, seat } from '../../test/web/fixtures.js';
import { MoveList } from '../src/components/MoveList';

const PLAYED = publicGame({
  moves: [
    record('e4', 'e2', 'e4', 'white'),
    record('e5', 'e7', 'e5', 'black'),
    record('Nf3', 'g1', 'f3', 'white')
  ]
});

describe('the move list', { tags: ['component'] }, () => {
  it('says so when no move has been played', () => {
    render(<MoveList game={publicGame()} />);

    expect(screen.getByText('No moves yet.')).toBeTruthy();
  });

  it('numbers the half-moves and reports the ply that was chosen', () => {
    const onSelectPly = vi.fn<(ply: number) => void>();
    render(<MoveList game={PLAYED} onSelectPly={onSelectPly} />);

    fireEvent.click(screen.getByRole('button', { name: 'e5' }));

    expect(onSelectPly).toHaveBeenCalledWith(2);
  });

  it('marks the selected ply', () => {
    render(<MoveList game={PLAYED} selectedPly={1} onSelectPly={() => {}} />);

    expect(screen.getByRole('button', { name: 'e4' }).className).toContain('bg-accent/15');
    expect(screen.getByRole('button', { name: 'e5' }).className).not.toContain('bg-accent/15');
  });

  it('hides notes while an agent game is still being played', () => {
    const agentGame = publicGame({
      seats: { white: seat('llm', 'Claude'), black: seat('human', 'Bob') },
      moves: [record('e4', 'e2', 'e4', 'white')]
    });
    const { rerender } = render(<MoveList game={agentGame} />);
    expect(screen.getByText('Move notes are hidden until the game ends.')).toBeTruthy();

    rerender(
      <MoveList
        game={{ ...agentGame, status: { phase: 'draw', winner: null, reason: 'Stalemate' } }}
      />
    );
    expect(screen.queryByText('Move notes are hidden until the game ends.')).toBeNull();
  });

  it('labels a classified move with its review verdict', () => {
    render(<MoveList game={PLAYED} qualities={{ 1: 'blunder' }} onSelectPly={() => {}} />);

    expect(screen.getByRole('img', { name: 'Blunder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'e4 (Blunder)' })).toBeTruthy();
  });

  it('keeps a move note readable when the list is not clickable', () => {
    const annotated = publicGame({
      moves: [{ ...record('e4', 'e2', 'e4', 'white'), note: 'Only move' }]
    });
    render(<MoveList game={annotated} />);

    expect(screen.getByLabelText('e4: Only move').textContent).toContain('e4');
  });

  it('prints how long each move took to the right of the move', () => {
    const timed = publicGame({
      clock: {
        category: 'blitz',
        label: '3 + 2',
        baseMs: 180_000,
        incrementMs: 2_000,
        whiteMs: 180_600,
        blackMs: 57_000,
        turn: 'white',
        turnStartedAt: null
      },
      moves: [
        { ...record('e4', 'e2', 'e4', 'white'), clocks: { whiteMs: 180_600, blackMs: 180_000 } },
        { ...record('e5', 'e7', 'e5', 'black'), clocks: { whiteMs: 180_600, blackMs: 57_000 } }
      ]
    });
    render(<MoveList game={timed} />);

    expect(screen.getByTitle('Took 1.4s · 3:00 left').textContent).toBe('1.4s');
    expect(screen.getByTitle('Took 2m 5s · 0:57 left').textContent).toBe('2m 5s');
  });

  it('omits move timings for an untimed game', () => {
    render(<MoveList game={PLAYED} />);

    expect(screen.queryByTitle(/^Took /u)).toBeNull();
  });
});
