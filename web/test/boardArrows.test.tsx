import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { BoardArrow } from '../src/lib/boardArrows';
import { BoardArrows } from '../src/components/BoardArrows';

describe('the board arrows layer', { tags: ['component'] }, () => {
  it('draws each arrow in its own tone colour', () => {
    const arrows: readonly BoardArrow[] = [
      { from: 'e2', to: 'e4', tone: 'best' },
      { from: 'e1', to: 'g1', tone: 'enabled' },
      { from: 'h2', to: 'h3', tone: 'best', badge: 'best' },
      { from: 'c6', to: 'b8', tone: 'fork' }
    ];
    const { container } = render(<BoardArrows orientation="white" arrows={arrows} />);

    const groups = container.querySelectorAll<SVGGElement>('g[data-arrow-tone]');
    expect(groups).toHaveLength(4);
    // Opaque strokes inside an opacity group: the stem/head overlap cannot seam.
    expect(groups[0]?.querySelector('path')?.getAttribute('stroke')).toBe('rgb(151, 189, 77)');
    expect(groups[0]?.querySelector('[data-arrow-shape]')?.getAttribute('opacity')).toBe('0.7');
    expect(groups[1]?.querySelector('path')?.getAttribute('stroke')).toBe('rgb(247, 192, 69)');
    expect(groups[1]?.querySelector('[data-arrow-shape]')?.getAttribute('opacity')).toBe('0.88');
    // Both green arrows share the best-move style: lightened green with the icon.
    expect(groups[2]?.querySelector('path')?.getAttribute('stroke')).toBe('rgb(151, 189, 77)');
    expect(groups[2]?.querySelector('[data-arrow-shape]')?.getAttribute('opacity')).toBe('0.7');
    expect(groups[2]?.dataset.arrowFrom).toBe('h2');
    expect(groups[2]?.dataset.arrowTo).toBe('h3');
    expect(groups[3]?.querySelector('path')?.getAttribute('stroke')).toBe('rgb(247, 192, 69)');
    expect(groups[3]?.querySelector('[data-arrow-shape]')?.getAttribute('opacity')).toBe('0.88');
    // Fork arrows are plain: no numbers and no icons.
    expect(groups[3]?.querySelector('text')).toBeNull();
  });

  it('puts only the best badge icon inside the best-move arrow head', () => {
    const { container } = render(
      <BoardArrows
        orientation="white"
        arrows={[{ from: 'h2', to: 'h3', tone: 'best', badge: 'best' }]}
      />
    );

    const icon = container.querySelector('g[data-arrow-tone="best"] text');
    expect(icon?.textContent).toBe('★');
    expect(icon?.getAttribute('fill')).toBe('#ffffff');
    // The full circular badge image is not drawn.
    expect(container.querySelector('image')).toBeNull();
  });

  it('draws fork arrows without a number or icon', () => {
    const { container } = render(
      <BoardArrows orientation="white" arrows={[{ from: 'c6', to: 'b8', tone: 'fork' }]} />
    );

    const group = container.querySelector<SVGGElement>('g[data-arrow-tone="fork"]');
    expect(group).not.toBeNull();
    expect(group?.querySelector('text')).toBeNull();
    expect(group?.querySelector('image')).toBeNull();
  });

  it('draws nothing without a drawable arrow', () => {
    const empty = render(<BoardArrows orientation="white" arrows={[]} />);
    expect(empty.container.firstChild).toBeNull();
    empty.unmount();

    const invalid = render(
      <BoardArrows orientation="white" arrows={[{ from: 'zz', to: 'e4', tone: 'best' }]} />
    );
    expect(invalid.container.firstChild).toBeNull();
  });
});
