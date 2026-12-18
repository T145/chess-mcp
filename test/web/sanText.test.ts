import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';

import {
  parseSanText,
  type SanAnchor,
  type SanMove,
  type SanTextSegment
} from '../../web/src/lib/sanText.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const SCANDINAVIAN: SanAnchor = { startFen: START, moves: ['e4', 'd5', 'exd5', 'Nf6'] };

function fenAfter(moves: readonly string[]): string {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return chess.fen();
}

function movesOf(segments: readonly SanTextSegment[]): SanMove[] {
  return segments.flatMap((segment) => (segment.kind === 'move' ? [segment.move] : []));
}

function label(move: Readonly<SanMove>): string {
  return `${move.moveNumber}${move.side === 'black' ? '...' : '.'} ${move.san}`;
}

/** The lesson text from the chess.com screenshot, move by move. */
const SCREENSHOT_TEXT = `1. e4 d5 2. exd5 Nf6
The course also includes an alternative, standalone repertoire based on the 2...Nf6 Scandinavian, which is especially fun to play in rapid and blitz time controls.
3. d4
An entire chapter is devoted to 3. c4 covering both 3... e6 known as the Icelandic Gambit and 3... c6, which is another reliable option.
3rd move alternatives such as 3. Bb5+ and 3. Nc3 are also addressed.
3... Bg4
The fiery Portuguese Gambit is analyzed in detail here.`;

describe('move text in a reading', { tags: ['unit'] }, () => {
  it('round-trips the prose and splits the moves out of it', () => {
    const segments = parseSanText(SCREENSHOT_TEXT, SCANDINAVIAN);
    const rebuilt = segments
      .map((segment) => (segment.kind === 'text' ? segment.text : segment.move.san))
      .join('');

    expect(rebuilt).toBe(SCREENSHOT_TEXT);
    expect(movesOf(segments).map((move) => label(move))).toEqual([
      '1. e4',
      '1... d5',
      '2. exd5',
      '2... Nf6',
      '2... Nf6',
      '3. d4',
      '3. c4',
      '3... e6',
      '3... c6',
      '3. Bb5+',
      '3. Nc3',
      '3... Bg4'
    ]);
  });

  it('shows each move on the line the text is following', () => {
    const moves = movesOf(parseSanText(SCREENSHOT_TEXT, SCANDINAVIAN));

    // The main line grows through 3.d4, and the sideline paragraph continues
    // its own branch (3.c4 e6, 3.c4 c6) without capturing the story.
    expect(moves[1]?.fen).toBe(fenAfter(['e4', 'd5']));
    expect(moves[4]?.fen).toBe(fenAfter(['e4', 'd5', 'exd5', 'Nf6']));
    expect(moves[6]?.fen).toBe(fenAfter(['e4', 'd5', 'exd5', 'Nf6', 'c4']));
    expect(moves[7]?.fen).toBe(fenAfter(['e4', 'd5', 'exd5', 'Nf6', 'c4', 'e6']));
    expect(moves[8]?.fen).toBe(fenAfter(['e4', 'd5', 'exd5', 'Nf6', 'c4', 'c6']));
    // Alternatives return to the main line's prefix...
    expect(moves[9]?.fen).toBe(fenAfter(['e4', 'd5', 'exd5', 'Nf6', 'Bb5+']));
    expect(moves[10]?.fen).toBe(fenAfter(['e4', 'd5', 'exd5', 'Nf6', 'Nc3']));
    // ...and the paragraph after them continues the main line, not 3.Nc3.
    expect(moves[11]?.fen).toBe(fenAfter(['e4', 'd5', 'exd5', 'Nf6', 'd4', 'Bg4']));
    expect(moves.every((move) => move.ply !== null)).toBe(true);
  });

  it('splits a piece letter from the rest of the SAN for the icon', () => {
    const moves = movesOf(
      parseSanText('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. 0-0 Nf6 5. d4 exd4', {
        startFen: START,
        moves: []
      })
    );

    expect(moves.map((move) => [move.san, move.piece, move.rest])).toEqual([
      ['e4', null, 'e4'],
      ['e5', null, 'e5'],
      ['Nf3', 'n', 'f3'],
      ['Nc6', 'n', 'c6'],
      ['Bb5', 'b', 'b5'],
      ['a6', null, 'a6'],
      ['0-0', null, '0-0'],
      ['Nf6', 'n', 'f6'],
      ['d4', null, 'd4'],
      ['exd4', null, 'exd4']
    ]);
    expect(moves[6]?.fen).toBe(fenAfter(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'O-O']));
    expect(moves[2]?.side).toBe('white');
    expect(moves[3]?.side).toBe('black');
  });

  it('keeps suffixes on the move and still replays it', () => {
    const moves = movesOf(parseSanText('1. e4 d5 2. exd5 Nf6 3. Bb5+!', SCANDINAVIAN));
    const check = moves.at(-1);

    expect(check?.san).toBe('Bb5+!');
    expect(check?.piece).toBe('b');
    expect(check?.rest).toBe('b5+!');
    expect(check?.fen).toBe(fenAfter(['e4', 'd5', 'exd5', 'Nf6', 'Bb5+']));
  });

  it('leaves square names in prose alone', () => {
    const segments = parseSanText(
      "Black's bishop on c5 has no defender, and the knight on d4 is loose.",
      { startFen: START, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd4'] }
    );

    expect(movesOf(segments)).toEqual([]);

    const mixed = movesOf(
      parseSanText('White plays 5.d4 and the c5 bishop is loose.', {
        startFen: START,
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6']
      })
    );
    expect(mixed.map((move) => move.san)).toEqual(['d4']);
    expect(mixed[0]?.fen).toBe(
      fenAfter(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd4'])
    );
  });

  it('keeps a mention it cannot place, without a position', () => {
    const moves = movesOf(parseSanText('A line worth knowing is 6. Bg5.', SCANDINAVIAN));

    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ moveNumber: 6, side: 'white', san: 'Bg5', rest: 'g5' });
    expect(moves[0]?.fen).toBeNull();
    expect(moves[0]?.ply).toBeNull();
  });
});
