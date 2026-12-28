import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ErrorBoundary } from '../src/components/ErrorBoundary';

function Boom(): never {
  throw new Error('boom');
}

describe('the app error boundary', { tags: ['component'] }, () => {
  it('renders children when nothing fails', () => {
    render(
      <ErrorBoundary>
        <p>Safe</p>
      </ErrorBoundary>
    );

    expect(screen.getByText('Safe')).toBeTruthy();
  });

  it('shows a recovery panel instead of unmounting the app', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>
    );
    spy.mockRestore();

    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText('boom')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });
});
