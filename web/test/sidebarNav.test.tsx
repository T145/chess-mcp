import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Sidebar } from '../src/components/Sidebar';

function renderSidebar(pathname: string) {
  return render(
    <Sidebar
      pathname={pathname}
      collapsed={false}
      mobileOpen={false}
      connected
      account={null}
      accountBusy={false}
      onToggleCollapsed={vi.fn<() => void>()}
      onCloseMobile={vi.fn<() => void>()}
      onNewGame={vi.fn<() => void>()}
      onNewCourse={vi.fn<() => void>()}
      onAccount={vi.fn<() => void>()}
      onSignOut={vi.fn<() => void>()}
    />
  );
}

describe('Sidebar puzzle submenu', { tags: ['component'] }, () => {
  it('reveals Practice and Daily Puzzle under Puzzles when Puzzles is selected', () => {
    renderSidebar('/puzzles');

    expect(screen.getByRole('link', { name: 'Puzzles' }).getAttribute('href')).toBe('/puzzles');
    expect(screen.getByRole('link', { name: 'Practice' }).getAttribute('href')).toBe('/puzzles');
    expect(screen.getByRole('link', { name: 'Practice' }).getAttribute('aria-current')).toBe(
      'page'
    );
    const daily = screen.getByRole('link', { name: 'Daily Puzzle' });
    expect(daily.getAttribute('href')).toBe('/puzzles/daily');
    expect(daily.getAttribute('aria-current')).toBeNull();
  });

  it('highlights Daily Puzzle when the daily page is open, and hides the submenu elsewhere', () => {
    const { unmount } = renderSidebar('/puzzles/daily');
    const daily = screen.getByRole('link', { name: 'Daily Puzzle' });
    expect(daily.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Practice' }).getAttribute('aria-current')).toBeNull();
    unmount();

    renderSidebar('/analysis');
    expect(screen.queryByRole('link', { name: 'Daily Puzzle' })).toBeNull();
  });
});
