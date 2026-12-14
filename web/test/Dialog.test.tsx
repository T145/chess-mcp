import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Dialog } from '../src/components/Dialog';

describe('the dialog shell', { tags: ['component'] }, () => {
  it('opens the native modal it renders', () => {
    const { container } = render(
      <Dialog open onClose={() => {}} title="Join game">
        <p>Body</p>
      </Dialog>
    );

    expect(container.querySelector('dialog')?.open).toBe(true);
    expect(screen.getByRole('heading', { name: 'Join game' })).toBeTruthy();
    expect(screen.getByText('Body')).toBeTruthy();
  });

  it('closes again when the parent stops asking for it', () => {
    const { container, rerender } = render(
      <Dialog open onClose={() => {}} title="Join game">
        <p>Body</p>
      </Dialog>
    );

    rerender(
      <Dialog open={false} onClose={() => {}} title="Join game">
        <p>Body</p>
      </Dialog>
    );

    expect(container.querySelector('dialog')?.open).toBe(false);
  });

  it('reports the close button, and hides the title visually when asked', () => {
    const onClose = vi.fn<() => void>();
    const { container, rerender } = render(
      <Dialog open onClose={onClose} title="Join game" closeButton>
        <p>Body</p>
      </Dialog>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // With `hideTitle` the heading stays for screen readers but not on screen.
    rerender(
      <Dialog open onClose={onClose} title="Join game" closeButton hideTitle>
        <p>Body</p>
      </Dialog>
    );
    expect(container.querySelector('h2')?.className).toBe('sr-only');
  });

  it('closes instead of cancelling the escape key', () => {
    const onClose = vi.fn<() => void>();
    const { container } = render(
      <Dialog open onClose={onClose} title="Join game">
        <p>Body</p>
      </Dialog>
    );

    const dialog = container.querySelector('dialog');
    if (!dialog) throw new Error('no dialog element was rendered');
    fireEvent(dialog, new Event('cancel', { cancelable: true }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
