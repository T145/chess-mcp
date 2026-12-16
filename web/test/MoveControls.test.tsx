import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { GAME_MODE, createPreviewMode, reviewMode, type PreviewMode } from '../src/lib/boardMode';
import type { VariationMove } from '../src/lib/review';
import { moveReview } from '../../test/web/fixtures.js';
import { MoveControls } from '../src/components/MoveControls';

const LINE: readonly VariationMove[] = Array.from({ length: 5 }, (_, index) => ({
  san: `m${index + 1}`,
  from: 'a2',
  to: 'a3',
  color: 'white',
  promotion: null,
  fen: '8/8/8/8/8/8/8/8 w - - 0 1'
}));
const MISS = moveReview({
  ply: 20,
  color: 'white',
  san: 'a3',
  uci: 'a2a3',
  quality: 'miss'
});

function previewMode(step: number): PreviewMode {
  const mode = createPreviewMode(MISS, LINE, step);
  if (!mode) throw new Error(`No preview mode at step ${step}`);
  return mode;
}

describe('review navigation', { tags: ['component'] }, () => {
  it('reads game mode as the final position', () => {
    render(<MoveControls total={4} mode={GAME_MODE} onSelectPly={() => {}} />);

    expect(screen.getByText('Move 4 of 4')).toBeTruthy();
  });

  it('labels the start of the game', () => {
    render(<MoveControls total={4} mode={reviewMode(0)} onSelectPly={() => {}} />);

    expect(screen.getByText('Starting position')).toBeTruthy();
  });

  it('disables rewinding at the start and advancing at the end', () => {
    const { rerender } = render(
      <MoveControls total={4} mode={reviewMode(0)} onSelectPly={() => {}} />
    );
    expect(screen.getByRole('button', { name: 'Start of game' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Previous move' })).toHaveProperty('disabled', true);

    rerender(<MoveControls total={4} mode={GAME_MODE} onSelectPly={() => {}} />);
    expect(screen.getByRole('button', { name: 'Next move' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'End of game' })).toHaveProperty('disabled', true);
  });

  it('asks for neighbouring plies, with null meaning "go to the end"', () => {
    const onSelectPly = vi.fn<(ply: number | null) => void>();
    render(<MoveControls total={4} mode={reviewMode(2)} onSelectPly={onSelectPly} />);

    fireEvent.click(screen.getByRole('button', { name: 'Previous move' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next move' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start of game' }));
    fireEvent.click(screen.getByRole('button', { name: 'End of game' }));

    expect(onSelectPly.mock.calls).toEqual([[1], [3], [0], [null]]);
  });

  it('walks the preview line and labels its current step', () => {
    const onPreviewStep = vi.fn<(step: number | null) => void>();
    render(
      <MoveControls
        total={40}
        mode={previewMode(2)}
        onSelectPly={() => {}}
        onPreviewStep={onPreviewStep}
      />
    );

    expect(screen.getByText('Preview move 2 of 5')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Previous move' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next move' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start of game' }));
    fireEvent.click(screen.getByRole('button', { name: 'End of game' }));

    expect(onPreviewStep.mock.calls).toEqual([[1], [3], [1], [5]]);
  });

  it('exits preview when stepping past either end of the line', () => {
    const onPreviewStep = vi.fn<(step: number | null) => void>();
    const onSelectPly = vi.fn<(ply: number | null) => void>();
    const { rerender } = render(
      <MoveControls
        total={40}
        mode={previewMode(1)}
        onSelectPly={onSelectPly}
        onPreviewStep={onPreviewStep}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Previous move' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start of game' }));
    expect(onPreviewStep.mock.calls).toEqual([[null], [null]]);
    expect(onSelectPly).not.toHaveBeenCalled();

    onPreviewStep.mockClear();
    rerender(
      <MoveControls
        total={40}
        mode={previewMode(5)}
        onSelectPly={onSelectPly}
        onPreviewStep={onPreviewStep}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next move' }));
    fireEvent.click(screen.getByRole('button', { name: 'End of game' }));
    expect(onPreviewStep.mock.calls).toEqual([[null], [null]]);
    expect(onSelectPly).not.toHaveBeenCalled();
  });
});
