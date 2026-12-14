import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { lichessAnalysisUrl } from '../../src/shared/openings';
import { OpeningLabel } from '../src/components/OpeningLabel';

const ITALIAN = { eco: 'C50', name: 'Italian Game' };
const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';

describe('the opening label', { tags: ['component'] }, () => {
  it('shows the name and code as plain text when there is no position to explore', () => {
    const { container } = render(<OpeningLabel opening={ITALIAN} />);

    expect(container.textContent).toBe('Italian Game C50');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('links the code to the Lichess analysis board when a position is given', () => {
    render(<OpeningLabel opening={ITALIAN} fen={FEN} />);

    const link = screen.getByRole('link', { name: 'Open C50 in the Lichess opening explorer' });
    expect(link.getAttribute('href')).toBe(lichessAnalysisUrl(FEN));
    // A review opened from a new tab must not hand the app window over.
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
