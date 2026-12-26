import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewState } from '../../src/shared/protocol';
import { publicGame, moveReview, reviewSummary } from '../../test/web/fixtures.js';
import { ReviewPanel } from '../src/components/ReviewPanel';

// Badge artwork is a transport concern; the preview itself is what this covers.
vi.mock('../src/components/MoveBadge', () => ({
  MoveBadge: ({ quality }: Readonly<{ quality: string }>) => (
    <span data-testid="badge">{quality}</span>
  )
}));

const MISS = moveReview({
  ply: 1,
  color: 'white',
  san: 'a3',
  uci: 'a2a3',
  quality: 'miss',
  evalBeforeCp: 300,
  evalAfterCp: 100,
  winBefore: 82,
  winAfter: 60,
  bestMoveUci: 'e2e4',
  bestMoveSan: 'e4',
  pv: ['e2e4', 'e7e5', 'g1f3']
});

const REVIEW = reviewSummary({ moves: [MISS], evalGraph: [300, 100] });
const STATE: ReviewState = {
  gameId: 'game-1',
  phase: 'complete',
  done: 2,
  total: 2,
  review: REVIEW,
  error: null
};

describe('the miss explanation', { tags: ['component'] }, () => {
  it('shows the engine’s best line beneath the selected miss', () => {
    const onSelectPreviewStep = vi.fn<(step: number) => void>();
    const { container } = render(
      <ReviewPanel
        game={publicGame()}
        state={STATE}
        engine={null}
        busy={false}
        ratings={{ white: null, black: null }}
        selectedPly={1}
        selectedPreviewStep={null}
        onSelectPreviewStep={onSelectPreviewStep}
        onStart={() => {}}
        onRetryInstall={() => {}}
        onSelectPly={() => {}}
      />
    );

    expect(screen.getByText('a3 was a miss')).toBeTruthy();
    expect(container.textContent).toContain('A winning advantage was available.');
    expect(container.textContent).toContain('The engine preferred');

    // The best move appears both in the explanation and as the first PV move.
    expect(screen.getAllByText('e4').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('e5')).toBeTruthy();
    expect(screen.getByText('Nf3')).toBeTruthy();

    fireEvent.click(screen.getByTitle('Show the board after e4'));
    expect(onSelectPreviewStep).toHaveBeenCalledWith(1);
  });
});
