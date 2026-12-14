import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MoveControls } from '../src/components/MoveControls';

describe('review navigation', { tags: ['component'] }, () => {
  it('reads a null selection as the final position', () => {
    render(<MoveControls total={4} selectedPly={null} onSelectPly={() => {}} />);

    expect(screen.getByText('Move 4 of 4')).toBeTruthy();
  });

  it('labels the start of the game', () => {
    render(<MoveControls total={4} selectedPly={0} onSelectPly={() => {}} />);

    expect(screen.getByText('Starting position')).toBeTruthy();
  });

  it('disables rewinding at the start and advancing at the end', () => {
    const { rerender } = render(<MoveControls total={4} selectedPly={0} onSelectPly={() => {}} />);
    expect(screen.getByRole('button', { name: 'Start of game' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Previous move' })).toHaveProperty('disabled', true);

    rerender(<MoveControls total={4} selectedPly={null} onSelectPly={() => {}} />);
    expect(screen.getByRole('button', { name: 'Next move' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'End of game' })).toHaveProperty('disabled', true);
  });

  it('asks for neighbouring plies, with null meaning "go to the end"', () => {
    const onSelectPly = vi.fn<(ply: number | null) => void>();
    render(<MoveControls total={4} selectedPly={2} onSelectPly={onSelectPly} />);

    fireEvent.click(screen.getByRole('button', { name: 'Previous move' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next move' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start of game' }));
    fireEvent.click(screen.getByRole('button', { name: 'End of game' }));

    expect(onSelectPly.mock.calls).toEqual([[1], [3], [0], [null]]);
  });
});
