import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ErrorBanner, NotFoundState, ViewSkeleton } from '../src/components/ViewState';

describe('view states', { tags: ['component'] }, () => {
  it('renders nothing for a cleared error', () => {
    const { container } = render(<ErrorBanner message={null} />);

    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('announces a failure with the alert role', () => {
    render(<ErrorBanner message="That seat is taken" />);

    expect(screen.getByRole('alert').textContent).toBe('That seat is taken');
  });

  it('tells a visitor what is missing and how to get back', () => {
    render(
      <NotFoundState
        title="Game not found"
        description="This game may have been deleted."
        to="/games"
        action="Back to the lobby"
      />
    );

    expect(screen.getByRole('heading', { name: 'Game not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the lobby' }).getAttribute('href')).toBe(
      '/games'
    );
  });

  it('draws the loading skeleton without pretending to show content', () => {
    const { container } = render(<ViewSkeleton />);

    expect(container.textContent).toBe('');
    expect(container.querySelector('.animate-pulse')).not.toBeNull();
  });
});
