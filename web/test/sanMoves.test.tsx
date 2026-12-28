import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SanMoves } from '../src/components/analysis/SanMoves';

describe('the analysis move notation', { tags: ['component'] }, () => {
  it('numbers a line that opens on Black’s move', () => {
    const { container } = render(
      <SanMoves
        startPly={33}
        moves={[
          { san: 'Ng4', color: 'black' },
          { san: 'Kh1', color: 'white' },
          { san: 'e6', color: 'black' }
        ]}
      />
    );

    expect(container.textContent).toBe('17... Ng4 18. Kh1 e6');
  });

  it('numbers a line that opens on White’s move and draws the piece glyph', () => {
    const { container } = render(
      <SanMoves
        startPly={0}
        moves={[
          { san: 'e4', color: 'white' },
          { san: 'Nf6', color: 'black' }
        ]}
      />
    );

    expect(container.textContent).toBe('1. e4 Nf6');
    // The knight's letter sits in the screen-reader span; the glyph is drawn beside it.
    expect(container.querySelector('.move-piece.knight-black')).toBeTruthy();
  });
});
