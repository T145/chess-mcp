import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { mateScore } from '../../src/shared/eval.js';
import { moveReview, publicGame, reviewSummary, seat } from '../../test/web/fixtures.js';
import { ReviewPanel } from '../src/components/ReviewPanel';

interface Ratings {
  readonly white: { readonly value: number; readonly title: string } | null;
  readonly black: { readonly value: number; readonly title: string } | null;
}

const RATINGS: Ratings = {
  white: { value: 2300, title: '2300 rating from the imported game' },
  black: { value: 2450, title: '2450 rating from the imported game' }
};

function panel(ratings: Ratings = RATINGS, review = reviewSummary()) {
  const game = publicGame({
    seats: { white: seat('human', 'Alice', 2300), black: seat('human', 'Bob', 2450) },
    status: { phase: 'checkmate', winner: 'white', reason: 'checkmate' }
  });
  return (
    <ReviewPanel
      game={game}
      state={{
        gameId: game.id,
        phase: 'complete',
        done: 2,
        total: 2,
        review,
        error: null
      }}
      engine={null}
      busy={false}
      ratings={ratings}
      selectedPly={null}
      selectedPreviewStep={null}
      onSelectPreviewStep={() => {}}
      onStart={() => {}}
      onRetryInstall={() => {}}
      onSelectPly={() => {}}
    />
  );
}

describe('the review panel', { tags: ['component'] }, () => {
  it('shows each seat ELO rating in place of the colour label', () => {
    render(panel());

    // The accuracy cards and the quality count rows both carry the side labels.
    expect(screen.getAllByTitle('2300 rating from the imported game')).toHaveLength(2);
    expect(screen.getAllByTitle('2450 rating from the imported game')).toHaveLength(2);
    expect(screen.getAllByText('2300')).toHaveLength(2);
    expect(screen.getAllByText('2450')).toHaveLength(2);
    expect(screen.queryByText('white')).toBeNull();
    expect(screen.queryByText('black')).toBeNull();
    expect(screen.getByText('90.0%')).toBeTruthy();
    expect(screen.getByText('85.0%')).toBeTruthy();
  });

  it('keeps the colour labels when a seat has no rating', () => {
    render(panel({ white: null, black: null }));

    expect(screen.queryByTitle(/rating from the imported game/u)).toBeNull();
    expect(screen.getAllByText('white')).toHaveLength(2);
    expect(screen.getAllByText('black')).toHaveLength(2);
  });

  it('names the moves to mate in the move details', () => {
    render(
      panel(
        RATINGS,
        reviewSummary({
          evalGraph: [mateScore(3, true), mateScore(2, true)],
          moves: [
            moveReview({
              evalBeforeCp: mateScore(3, true),
              evalAfterCp: mateScore(2, true)
            })
          ]
        })
      )
    );

    expect(screen.getByTitle(/\+M3 → \+M2/u)).toBeTruthy();
  });
});
