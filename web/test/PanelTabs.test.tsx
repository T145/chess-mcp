import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PanelTabs } from '../src/components/PanelTabs';

const TABS = [
  { id: 'moves', label: 'Moves' },
  { id: 'review', label: 'Review', badge: 3 }
] as const;

describe('the panel tab strip', { tags: ['component'] }, () => {
  it('marks the active tab as pressed', () => {
    render(<PanelTabs tabs={TABS} active="review" onSelect={() => {}} />);

    expect(screen.getByRole('button', { name: /Moves/u }).getAttribute('aria-pressed')).toBe(
      'false'
    );
    expect(screen.getByRole('button', { name: /Review/u }).getAttribute('aria-pressed')).toBe(
      'true'
    );
  });

  it('reports the tab that was chosen', () => {
    const onSelect = vi.fn<(id: string) => void>();
    render(<PanelTabs tabs={TABS} active="moves" onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: /Review/u }));

    expect(onSelect).toHaveBeenCalledWith('review');
  });

  it('renders a badge inside the tab and a muted right-hand note', () => {
    const { container } = render(
      <PanelTabs tabs={TABS} active="moves" onSelect={() => {}} right="12 moves" />
    );

    expect(screen.getByRole('button', { name: /Review/u }).textContent).toBe('Review3');
    expect(container.textContent).toContain('12 moves');
  });
});
