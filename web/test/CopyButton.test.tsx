import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CopyButton } from '../src/components/CopyButton';

describe('the copy button', { tags: ['component'] }, () => {
  it('reports a click while idle', () => {
    const onClick = vi.fn<() => void>();
    render(
      <CopyButton copied={false} onClick={onClick}>
        Copy invite
      </CopyButton>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy invite' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('swaps to the confirmation label only while copied', () => {
    const { rerender } = render(
      <CopyButton copied={false} onClick={() => {}}>
        Copy
      </CopyButton>
    );
    expect(screen.getByRole('button').textContent).toBe('Copy');

    rerender(
      <CopyButton copied onClick={() => {}} copiedLabel="Copied!">
        Copy
      </CopyButton>
    );
    expect(screen.getByRole('button').textContent).toBe('Copied!');
  });

  it('keeps the idle label when no confirmation label is given', () => {
    render(
      <CopyButton copied onClick={() => {}}>
        Copy
      </CopyButton>
    );
    expect(screen.getByRole('button').textContent).toBe('Copy');
  });

  it('swallows clicks while disabled', () => {
    const onClick = vi.fn<() => void>();
    render(
      <CopyButton copied={false} onClick={onClick} disabled>
        Copy
      </CopyButton>
    );

    fireEvent.click(screen.getByRole('button'));

    expect(onClick).not.toHaveBeenCalled();
    expect(screen.getByRole('button')).toHaveProperty('disabled', true);
  });
});
