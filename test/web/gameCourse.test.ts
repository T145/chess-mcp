import { describe, expect, it } from 'vitest';

import type { BookPly } from '../../src/shared/openings.js';
import { courseFromGame } from '../../web/src/lib/gameCourse.js';
import { E4_E5_NF3_FEN, courseOpening, publicGame, record, reviewSummary } from './fixtures.js';

/** The first four plies follow theory; the fifth is the game's own move. */
const IN_BOOK: readonly BookPly[] = [
  { book: true, opening: { eco: 'C20', name: "King's Pawn Game" } },
  { book: true, opening: { eco: 'C20', name: "King's Pawn Game" } },
  { book: true, opening: { eco: 'C44', name: "King's Pawn Game" } },
  { book: true, opening: { eco: 'C44', name: "King's Pawn Game" } },
  { book: false, opening: { eco: 'C44', name: "King's Pawn Game" } }
];

const PLAYED = publicGame({
  fen: E4_E5_NF3_FEN,
  moves: [
    record('e4', 'e2', 'e4', 'white'),
    record('e5', 'e7', 'e5', 'black'),
    record('Nf3', 'g1', 'f3', 'white'),
    record('Nc6', 'b8', 'c6', 'black'),
    record('Bb5', 'f1', 'b5', 'white')
  ]
});

const OPENING = courseOpening('Ruy Lopez', ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], 'C60');

describe('course seeded from a game', { tags: ['unit'] }, () => {
  it('stores the theory the game actually played and where it left the book', () => {
    const request = courseFromGame({
      game: PLAYED,
      opening: OPENING,
      bookPlies: IN_BOOK,
      side: 'white',
      authorName: 'Agent'
    });

    expect(request.name).toBe('Agent');
    expect(request.side).toBe('white');
    expect(request.title).toBe('Ruy Lopez — game game-1');
    expect(request.opening).toEqual({
      eco: 'C60',
      name: 'Ruy Lopez',
      moves: ['e4', 'e5', 'Nf3', 'Nc6']
    });
    expect(request.description).toContain('Seeded from game game-1.');
    expect(request.description).toContain('Alice (White) vs Bob (Black) — White to move.');
    expect(request.description).toContain('Theory played: 1. e4 e5 2. Nf3 Nc6.');
    expect(request.description).toContain('left the opening book at ply 5 with Bb5');
    // The literal line an author must replay is in the description, not a PGN.
    expect(request.description).toContain('Game moves (5 plies)');
    expect(request.description).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5');
  });

  it('says the game stayed in the book instead of inventing a deviation', () => {
    const request = courseFromGame({
      game: PLAYED,
      opening: OPENING,
      bookPlies: IN_BOOK.map((ply) => ({ book: true, opening: ply.opening })),
      side: null,
      authorName: 'Agent'
    });

    expect(request.description).toContain('The game stayed in the opening book.');
    // No side was supplied, so the opening name decides it.
    expect(request.side).toBe('white');
  });

  it('seeds a game with no book line without claiming an opening', () => {
    const request = courseFromGame({
      game: publicGame(),
      opening: OPENING,
      bookPlies: [],
      side: null,
      authorName: 'Agent'
    });

    expect(request.opening).toBeNull();
    expect(request.title).toBe('Ruy Lopez — game game-1');
    expect(request.description).toContain('Opening: Ruy Lopez (C60).');
    expect(request.description).not.toContain('Theory played');
  });

  it('appends the review accuracy and the five costliest moments', () => {
    const moves = [1, 2, 3, 4, 5, 6].map((ply) => ({
      ply,
      color: ply % 2 === 1 ? ('white' as const) : ('black' as const),
      san: 'e4',
      uci: 'e2e4',
      quality: 'blunder' as const,
      evalBeforeCp: 0,
      evalAfterCp: -100,
      cpLoss: ply * 100,
      winBefore: 50,
      winAfter: 40,
      accuracy: 20,
      bestMoveUci: 'd2d4',
      bestMoveSan: 'd4',
      pv: [],
      depth: 12
    }));
    const review = reviewSummary({ moves, depth: 14 });

    const request = courseFromGame({
      game: PLAYED,
      opening: OPENING,
      bookPlies: IN_BOOK,
      side: 'white',
      authorName: 'Agent',
      review
    });

    expect(request.description).toContain('Engine analysis (depth 14): White 90.0% accuracy');
    expect(request.description).toContain('Errors: White 0 mistakes, 0 misses, 0 blunders');
    // Sorted by cost, capped at five entries, and phrased in pawns.
    expect(request.description).toContain(
      '- Ply 6: black played e4 (blunder, lost 6.0 pawns; best was d4)'
    );
    expect(request.description).toContain('- Ply 2: black played e4');
    expect(request.description).not.toContain('- Ply 1:');
  });

  it('keeps a long title and description inside the API limits', () => {
    const longName = 'X'.repeat(200);
    const request = courseFromGame({
      game: PLAYED,
      opening: courseOpening(longName, ['e4']),
      bookPlies: IN_BOOK,
      side: 'white',
      authorName: 'Agent'
    });

    expect(request.title).toHaveLength(120);
    expect((request.description ?? '').length).toBeLessThanOrEqual(4_000);
  });
});
