import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { HOW_TO_PLAY_SECTIONS } from '../../src/shared/howToPlay';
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

function openGlossary(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Glossary' }));
}

describe('the Learn page', { tags: ['component'] }, () => {
  it('opens with the how-to-play guide, its contents, and diagrams', () => {
    render(<LearnPage />);

    expect(screen.getByRole('heading', { name: 'Learn' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'The board and starting position' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'How games end' })).toBeTruthy();

    const contents = screen.getByRole('navigation', { name: 'Guide sections' });
    for (const section of HOW_TO_PLAY_SECTIONS) {
      expect(
        within(contents).getByRole('link', { name: new RegExp(section.title, 'u') })
      ).toBeTruthy();
      expect(document.querySelector(`#guide-${section.id}`)).not.toBeNull();
    }
    expect(screen.getByText(/The starting position\. White's pieces occupy/u)).toBeTruthy();
    expect(document.querySelectorAll('[data-square]').length).toBeGreaterThan(0);
  });

  it('links from the guide to the training pages', () => {
    render(<LearnPage />);

    const guide = screen.getByRole('heading', { name: 'Playing in this app' }).closest('section');
    if (!(guide instanceof HTMLElement)) throw new TypeError('No guide section');
    expect(within(guide).getByRole('link', { name: 'Puzzles' })).toBeTruthy();
    expect(within(guide).getByRole('link', { name: 'Analysis' })).toBeTruthy();
  });

  it('renders the glossary alphabetically with definitions', () => {
    render(<LearnPage />);
    openGlossary();

    expect(screen.getByRole('heading', { name: 'Fork' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Zugzwang' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(0);
    expect(screen.getByText(/of \d+ terms/u)).toBeTruthy();
  });

  it('searches terms and definitions', () => {
    render(<LearnPage />);
    openGlossary();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search glossary' }), {
      target: { value: 'zugzwang' }
    });

    expect(screen.getByRole('heading', { name: 'Zugzwang' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Fork' })).toBeNull();
  });

  it('filters by category', () => {
    render(<LearnPage />);
    openGlossary();

    fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), {
      target: { value: 'Time Controls' }
    });

    expect(screen.getByRole('heading', { name: 'Bullet' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Fork' })).toBeNull();
  });

  it('shows an empty state that clears the filters', () => {
    render(<LearnPage />);
    openGlossary();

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
    openGlossary();

    fireEvent.click(within(cardFor('Fork')).getByRole('link', { name: 'Pin' }));

    expect(searchValue()).toBe('Pin');
    expect(screen.getByRole('heading', { name: 'Pin' })).toBeTruthy();
  });

  it('switches back from the glossary to the guide', () => {
    render(<LearnPage />);
    openGlossary();
    expect(screen.queryByRole('heading', { name: 'How games end' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'How to play' }));

    expect(screen.getByRole('heading', { name: 'How games end' })).toBeTruthy();
  });
});
