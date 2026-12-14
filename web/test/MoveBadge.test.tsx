import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MoveBadge } from '../src/components/MoveBadge';

describe('the review badge', { tags: ['component'] }, () => {
  it('serves the mirrored badge for the quality at the requested size', () => {
    render(<MoveBadge quality="best" size={18} />);

    const badge = screen.getByRole('img', { name: 'Best' });
    expect(badge.getAttribute('src')).toBe('/badges/classification-best.svg');
    expect(badge.getAttribute('width')).toBe('18');
    expect(badge.getAttribute('height')).toBe('18');
  });

  it('falls back to the review glyph when the badge cannot load', () => {
    const { container } = render(<MoveBadge quality="brilliant" />);

    fireEvent.error(screen.getByRole('img', { name: 'Brilliant' }));

    // The glyph is the same mark the review uses in text, so the badge stays readable.
    expect(container.textContent).toBe('!!');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('draws a dot for a quality that has no glyph', () => {
    const { container } = render(<MoveBadge quality="good" />);

    fireEvent.error(screen.getByRole('img', { name: 'Good' }));

    expect(container.textContent).toBe('');
    expect(container.querySelector('.rounded-full')).not.toBeNull();
  });
});
