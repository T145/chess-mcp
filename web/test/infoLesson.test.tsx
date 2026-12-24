import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { InformationalLesson } from '../../src/shared/course';
import { InfoLesson, type InfoMoveSelection } from '../src/components/course/InfoLesson';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const ANCHOR = { startFen: START_FEN, moves: ['e4', 'd5', 'exd5', 'Nf6'] };

const LESSON: InformationalLesson = {
  id: 'origins',
  kind: 'informational',
  title: 'Where the name comes from',
  intro: 'Read this before the games.',
  body: 'Named after Ruy Lopez de Segura.\nHe analysed it in 1561.',
  citations: [
    {
      title: 'Libro de la invencion liberal',
      url: 'https://example.com/libro',
      author: 'Ruy Lopez de Segura',
      year: '1561'
    }
  ]
};

describe('an informational lesson', { tags: ['component'] }, () => {
  it('renders the reading text and links every citation externally', () => {
    render(
      <InfoLesson lesson={LESSON} anchor={ANCHOR} selectedIndex={null} onSelectMove={() => {}} />
    );

    expect(screen.getByText(/Read this before the games\./u)).toBeTruthy();
    expect(screen.getByText(/He analysed it in 1561\./u)).toBeTruthy();

    const link = screen.getByRole('link', { name: 'Libro de la invencion liberal' });
    expect(link.getAttribute('href')).toBe('https://example.com/libro');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('Ruy Lopez de Segura, 1561')).toBeTruthy();
  });

  it('draws asterisks around a title as italics, in the reading and in a source', () => {
    const lesson: InformationalLesson = {
      id: 'italics',
      kind: 'informational',
      title: 'Italics',
      body: 'Ercole del Rio wrote *Sopra il giuoco degli Scacchi* (On the game of chess) in 1750.',
      citations: [
        { title: '*Sopra il giuoco degli Scacchi*, 1750', url: 'https://example.com/delrio' }
      ]
    };
    const { container } = render(
      <InfoLesson lesson={lesson} anchor={ANCHOR} selectedIndex={null} onSelectMove={() => {}} />
    );

    const italics = [...container.querySelectorAll('em')].map((em) => em.textContent);
    expect(italics).toEqual(['Sopra il giuoco degli Scacchi', 'Sopra il giuoco degli Scacchi']);
    // The asterisks are markup, not text.
    expect(container.textContent).not.toContain('*');
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('https://example.com/delrio');
    expect(link.textContent).toBe('Sopra il giuoco degli Scacchi, 1750');
  });

  it('turns moves into clickable tokens that report their position', () => {
    const onSelectMove = vi.fn<(selection: InfoMoveSelection | null) => void>();
    const lesson: InformationalLesson = {
      id: 'roadmap',
      kind: 'informational',
      title: 'Roadmap',
      body: '1. e4 d5 2. exd5 Nf6 3. d4 Bg4',
      citations: [{ title: 'Libro', url: 'https://example.com/libro' }]
    };
    const { rerender } = render(
      <InfoLesson
        lesson={lesson}
        anchor={ANCHOR}
        selectedIndex={null}
        onSelectMove={onSelectMove}
      />
    );

    // The piece letter stays the accessible name even though a glyph draws it.
    const bishop = screen.getByRole('button', { name: 'Bg4' });
    expect(bishop.getAttribute('aria-pressed')).toBe('false');
    expect(bishop.querySelector('.move-piece.bishop-black')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Nf6' }).querySelector('.move-piece.knight-black')
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'exd5' })).toBeTruthy();

    fireEvent.click(bishop);
    const selection = onSelectMove.mock.calls[0]?.[0];
    expect(selection?.lastMove).toEqual({
      san: 'Bg4',
      from: 'c8',
      to: 'g4',
      color: 'black'
    });
    expect(selection?.fen).toBe('rn1qkb1r/ppp1pppp/5n2/3P4/3P2b1/8/PPP2PPP/RNBQKBNR w KQkq - 1 4');
    expect(typeof selection?.index).toBe('number');

    // Once it is the selected move, clicking it again clears the board.
    rerender(
      <InfoLesson
        lesson={lesson}
        anchor={ANCHOR}
        selectedIndex={selection?.index ?? null}
        onSelectMove={onSelectMove}
      />
    );
    expect(screen.getByRole('button', { name: 'Bg4' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Bg4' }));
    expect(onSelectMove).toHaveBeenLastCalledWith(null);
  });
});
