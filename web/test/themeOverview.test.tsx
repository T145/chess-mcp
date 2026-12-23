import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ThemeOverview, type ThemeOverviewData } from '../src/components/ThemeOverview';

const ALPHA_INK: ThemeOverviewData = {
  name: 'Alpha Ink',
  author: 'Eric Bentzen',
  license: 'free for personal non commercial use',
  licenseUrl: 'http://www.enpassant.dk/chess/downl/alpha.zip',
  source: 'ShareChess',
  sourceUrl: 'https://github.com/sharechess/sharechess/tree/main/public/pieces/alpha_ink'
};

describe('the theme overview', { tags: ['component'] }, () => {
  it('names the theme and links its licence and its source', () => {
    render(<ThemeOverview theme={ALPHA_INK} />);

    expect(screen.getByRole('heading', { name: 'Alpha Ink' })).toBeTruthy();
    expect(screen.getByText('Eric Bentzen')).toBeTruthy();
    const licence = screen.getByRole('link', { name: ALPHA_INK.license });
    expect(licence.getAttribute('href')).toBe(ALPHA_INK.licenseUrl);
    const source = screen.getByRole('link', { name: 'ShareChess' });
    expect(source.getAttribute('href')).toBe(ALPHA_INK.sourceUrl);
    expect(screen.queryByText('Recolour of')).toBeNull();
  });

  it('names the set a colour variant redraws', () => {
    render(<ThemeOverview theme={ALPHA_INK} basedOn="Alpha" />);

    expect(screen.getByText('Recolour of')).toBeTruthy();
    expect(screen.getByText('Alpha')).toBeTruthy();
  });

  it('stands in for a backdrop that is not chosen', () => {
    render(<ThemeOverview theme={null} />);

    expect(screen.getByRole('heading', { name: 'None' })).toBeTruthy();
    expect(screen.getByText('No backdrop behind the board.')).toBeTruthy();
  });
});
