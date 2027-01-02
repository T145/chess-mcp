import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LearnPage } from '../src/components/LearnPage';

function cardFor(term: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: term });
  const card = heading.closest('article');
  if (!(card instanceof HTMLElement)) throw new TypeError(`No card for ${term}`);
  return card;
}

function searchValue(): string {
  const input = screen.getByRole('searchbox', { name: 'Search glossary' });
  if (!(input instanceof HTMLInputElement)) throw new TypeError('Expected a search input');
  return input.value;
}

describe('the Learn page', { tags: ['component'] }, () => {
  it('renders the glossary alphabetically with definitions', () => {
    render(<LearnPage />);

    expect(screen.getByRole('heading', { name: 'Learn' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Fork' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Zugzwang' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(0);
    expect(screen.getByText(/of \d+ terms/u)).toBeTruthy();
  });

  it('searches terms and definitions', () => {
    render(<LearnPage />);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search glossary' }), {
      target: { value: 'zugzwang' }
    });

    expect(screen.getByRole('heading', { name: 'Zugzwang' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Fork' })).toBeNull();
  });

  it('filters by category', () => {
    render(<LearnPage />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), {
      target: { value: 'Time Controls' }
    });

    expect(screen.getByRole('heading', { name: 'Bullet' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Fork' })).toBeNull();
  });

  it('shows an empty state that clears the filters', () => {
    render(<LearnPage />);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search glossary' }), {
      target: { value: 'xyzzy' }
    });
    expect(screen.getByText(/No terms match/u)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(screen.getByRole('heading', { name: 'Fork' })).toBeTruthy();
    expect(searchValue()).toBe('');
  });

  it('jumps to a related term from a see-also link', () => {
    render(<LearnPage />);

    fireEvent.click(within(cardFor('Fork')).getByRole('link', { name: 'Pin' }));

    expect(searchValue()).toBe('Pin');
    expect(screen.getByRole('heading', { name: 'Pin' })).toBeTruthy();
  });

  it('switches to the how-to-play tab', () => {
    render(<LearnPage />);

    fireEvent.click(screen.getByRole('button', { name: 'How to play' }));

    expect(screen.getByText(/step-by-step/u)).toBeTruthy();
    expect(screen.queryByRole('searchbox', { name: 'Search glossary' })).toBeNull();
  });
});
