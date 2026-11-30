/**
 * Opening-book support for bots.
 *
 * Bots reuse the app's own downloaded Lichess opening dataset (CC0-1.0) through
 * the same position-keyed index the review uses, so a bot that knows theory
 * plays the lines the app already labels as "book" instead of repeating one
 * engine line every game.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { OPENINGS_RELEASE } from '../openings/release.js';
import { bookContinuations, parseBookText } from '../shared/openings.js';
import type { OpeningBook } from '../shared/openings.js';

/** The app's book if it has been downloaded, otherwise null (bots still play). */
export function loadBook(dataDir: string): OpeningBook | null {
  const file = path.join(dataDir, 'openings', OPENINGS_RELEASE.tag, 'book.tsv');
  try {
    return parseBookText(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * A random move from the book continuations of `fen`. Uniform choice is
 * deliberate: the dataset carries no frequencies, and picking at random is what
 * keeps two bot games from following the same twenty plies.
 */
export function pickBookMove(
  fen: string,
  book: OpeningBook,
  random: () => number = Math.random
): string | null {
  const options = bookContinuations(fen, book);
  if (options.length === 0) return null;
  const index = Math.floor(random() * options.length);
  return options[index]?.uci ?? options[0]?.uci ?? null;
}
