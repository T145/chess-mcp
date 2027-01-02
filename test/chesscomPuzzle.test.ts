import { describe, expect, it } from 'vitest';

import {
  chessComDailyId,
  isUtcDate,
  parseChessComPuzzle,
  utcDate
} from '../src/puzzles/chesscom.js';
import { attemptPuzzle, puzzleView } from '../src/puzzles/core.js';
import { CHESSCOM_DAILY, CHESSCOM_RANDOM } from './puzzleFixtures.js';

describe('Chess.com puzzle payloads', { tags: ['integration'] }, () => {
  it('turns the daily payload into an unrated stored puzzle', () => {
    const { stored, meta } = parseChessComPuzzle(CHESSCOM_DAILY, 'daily');

    expect(stored.id).toBe('chesscom-daily-2027-01-01');
    expect(stored.source).toBe('chesscom');
    expect(stored.rating).toBe(0);
    expect(stored.solver).toBe('white');
    expect(stored.fen).toBe(CHESSCOM_DAILY.fen);
    expect(stored.moves).toBe('e8h8 g7h8 f7f8n');
    expect(stored.setupMove).toBeNull();
    expect(stored.title).toBe('The New You');
    expect(stored.publishedAt).toBe(1_798_790_400_000);
    expect(stored.sourceUrl).toBe('https://www.chess.com/daily/2027-01-01');
    expect(stored.imageUrl).toContain('dynboard');
    expect(stored.popularity).toBe(0);
    expect(stored.plays).toBe(0);
    expect(meta).toEqual({
      title: 'The New You',
      url: 'https://www.chess.com/daily/2027-01-01',
      publishTime: 1_798_790_400_000,
      imageUrl: CHESSCOM_DAILY.image
    });
    const view = puzzleView(stored);
    expect(view.rating).toBeNull();
    expect(view.moveCount).toBe(2);
    expect(view.title).toBe('The New You');
    expect(view.publishedAt).toBe(1_798_790_400_000);
    expect(view.imageUrl).toContain('dynboard');
    expect(view.sourceUrl).toBe('https://www.chess.com/daily/2027-01-01');
    expect(view.popularity).toBe(0);
    expect(view.plays).toBe(0);

    // The parsed solution plays through the ordinary attempt checker.
    const first = attemptPuzzle(stored, 'e8h8', 0);
    expect(first.correct).toBe(true);
    expect(first.solved).toBe(false);
    const second = attemptPuzzle(stored, 'f7f8n', 1);
    expect(second.correct).toBe(true);
    expect(second.solved).toBe(true);
  });

  it('keys a random past puzzle by its own UTC date, like the daily puzzle', () => {
    const first = parseChessComPuzzle(CHESSCOM_RANDOM, 'random');
    const second = parseChessComPuzzle({ ...CHESSCOM_RANDOM }, 'random');

    expect(first.stored.id).toBe('chesscom-daily-2013-07-08');
    expect(second.stored.id).toBe(first.stored.id);
    expect(first.stored.moves).toBe('d6h6 h7g8 f5e7');
    expect(first.stored.title).toBe('The Right Pieces At The Right Time');
    expect(first.meta.publishTime).toBe(1_373_266_800_000);
  });

  it('names daily ids by UTC date', () => {
    expect(utcDate(1_798_790_400_000)).toBe('2027-01-01');
    expect(chessComDailyId(1_798_790_400_000)).toBe('chesscom-daily-2027-01-01');
    expect(isUtcDate('2027-01-01')).toBe(true);
    expect(isUtcDate('2027-02-30')).toBe(false);
    expect(isUtcDate('today')).toBe(false);
  });

  it('rejects unreadable or unsupported payloads', () => {
    expect(() => parseChessComPuzzle(null, 'daily')).toThrow(/could not be read/u);
    expect(() => parseChessComPuzzle({ ...CHESSCOM_DAILY, fen: 'not a fen' }, 'daily')).toThrow(
      /not a valid FEN/u
    );
    expect(() => parseChessComPuzzle({ ...CHESSCOM_DAILY, pgn: '' }, 'daily')).toThrow(
      /solution was missing/u
    );
    expect(() => parseChessComPuzzle({ ...CHESSCOM_DAILY, pgn: '1. e4 *' }, 'daily')).toThrow(
      /not legal/u
    );
    expect(() =>
      parseChessComPuzzle({ ...CHESSCOM_DAILY, publish_time: 'yesterday' }, 'daily')
    ).toThrow(/publish time/u);

    const variantPgn = `[Variant "Chess960"]\n[FEN "${CHESSCOM_DAILY.fen}"]\n\n1. Rh8+ *`;
    expect(() => parseChessComPuzzle({ ...CHESSCOM_DAILY, pgn: variantPgn }, 'daily')).toThrow(
      /variant is not supported/u
    );

    // A legal but different header position: same pieces, different move clock.
    const otherFen = '4R3/p4Pbk/b5pp/1q1Q2n1/1p1B4/6P1/P3rPBP/6K1 w - - 0 5';
    const mismatchedPgn = CHESSCOM_DAILY.pgn.replace(CHESSCOM_DAILY.fen, otherFen);
    expect(() => parseChessComPuzzle({ ...CHESSCOM_DAILY, pgn: mismatchedPgn }, 'daily')).toThrow(
      /different position/u
    );
  });
});
