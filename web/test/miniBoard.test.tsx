import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { START_FEN } from '../../test/web/fixtures.js';
import { MiniBoard } from '../src/components/MiniBoard';

function squares(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[data-square]')].map(
    (element) => element.dataset.square ?? ''
  );
}

describe('the mini board', { tags: ['component'] }, () => {
  it('draws the ranks from White’s side by default', () => {
    render(<MiniBoard fen={START_FEN} />);

    const order = squares();
    expect(order).toHaveLength(64);
    expect(order[0]).toBe('a8');
    expect(order[63]).toBe('h1');
  });

  it('flips for Black and tints highlighted squares', () => {
    const { container } = render(
      <MiniBoard fen={START_FEN} orientation="black" highlight={['e4', 'e2']} />
    );

    const order = squares();
    expect(order[0]).toBe('h1');
    expect(order[63]).toBe('a8');
    expect(container.querySelector('[data-square="e4"]')?.getAttribute('style')).toContain(
      '255, 213, 79'
    );
    // The starting position's pawn sits on e2, so the tinted square still draws it.
    expect(container.querySelectorAll('[data-square="e2"] img')).toHaveLength(1);
    expect(container.querySelector('[data-square="d4"]')?.getAttribute('style')).not.toContain(
      '255, 213, 79'
    );
  });
});
