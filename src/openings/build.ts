import { Chess } from 'chess.js';

import { normalizeFen, type OpeningBook, type OpeningLine } from '../shared/openings.js';
import type { OpeningInfo } from '../shared/protocol.js';

export interface OpeningSourceText {
  readonly name: string;
  readonly text: string;
}

/** `1.` / `1...` tokens, exactly as they appear in the dataset's PGN column. */
const MOVE_NUMBER = /\d+\.(?:\.\.)?/ug;

/**
 * Turn the five ECO TSVs (`eco\tname\tpgn`) into a position-keyed book.
 *
 * Every intermediate position of every line is indexed, so a game that follows
 * a known line is recognised even when the dataset never names that prefix. The
 * first line to name a position wins; later transpositions only fill in blanks.
 */
export function buildOpeningBook(sources: readonly OpeningSourceText[]): OpeningBook {
  const book = new Map<string, OpeningInfo | null>();

  for (const source of sources) {
    for (const rawLine of source.text.split('\n')) {
      const line = rawLine.trimEnd();
      if (line.length === 0 || line.startsWith('eco\t')) continue;

      const [eco, name, pgn] = line.split('\t');
      if (!eco || !name || !pgn) continue;

      const chess = new Chess();
      const keys: string[] = [];
      let valid = true;

      for (const token of pgn.replaceAll(MOVE_NUMBER, ' ').split(/\s+/u)) {
        if (token.length === 0) continue;
        try {
          chess.move(token);
        } catch {
          valid = false;
          break;
        }
        const key = normalizeFen(chess.fen());
        if (!key) {
          valid = false;
          break;
        }
        keys.push(key);
      }

      if (!valid || keys.length === 0) continue;

      for (const key of keys.slice(0, -1)) {
        if (!book.has(key)) book.set(key, null);
      }
      const last = keys.at(-1);
      if (last && !book.get(last)) book.set(last, { eco, name });
    }
  }

  return book;
}

/** Opening lines never need more than this many plies to identify a course. */
const MAX_CATALOG_MOVES = 30;

/**
 * Turn the same ECO TSVs into a line catalog: one `eco \t name \t moves` record
 * per named opening. The first line to claim a name wins, matching how
 * {@link buildOpeningBook} resolves shared positions, and SAN is re-emitted in
 * chess.js's canonical form so consumers can replay it directly.
 */
export function buildOpeningCatalog(sources: readonly OpeningSourceText[]): OpeningLine[] {
  const byName = new Map<string, OpeningLine>();

  for (const source of sources) {
    for (const rawLine of source.text.split('\n')) {
      const line = rawLine.trimEnd();
      if (line.length === 0 || line.startsWith('eco\t')) continue;

      const [eco, name, pgn] = line.split('\t');
      if (!eco || !name || !pgn || byName.has(name)) continue;

      const chess = new Chess();
      const moves: string[] = [];
      let valid = true;

      for (const token of pgn.replaceAll(MOVE_NUMBER, ' ').split(/\s+/u)) {
        if (token.length === 0) continue;
        try {
          moves.push(chess.move(token).san);
        } catch {
          valid = false;
          break;
        }
      }

      if (!valid || moves.length === 0) continue;
      byName.set(name, { eco, name, moves: moves.slice(0, MAX_CATALOG_MOVES) });
    }
  }

  return [...byName.values()].toSorted(
    (a, b) => a.eco.localeCompare(b.eco) || a.name.localeCompare(b.name)
  );
}

