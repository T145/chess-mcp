/**
 * Explorer statistics from the games saved in this app: for a position, how
 * often each continuation was played and how those games ended.
 */
import { Chess } from 'chess.js';

import type { ExplorerGame, ExplorerMove, ExplorerPosition } from '../shared/explorer.js';
import { explorerMove } from '../shared/explorer.js';
import { normalizeFen } from '../shared/openings.js';
import type { PublicGame } from '../shared/protocol.js';

const TOP_GAMES = 5;

type Outcome = 'white' | 'draw' | 'black';

interface MoveTally {
  readonly san: string;
  readonly white: number;
  readonly draws: number;
  readonly black: number;
}

interface Match {
  readonly game: PublicGame;
  readonly uci: string;
  readonly san: string;
  readonly outcome: Outcome;
}

function emptyPosition(fen: string): ExplorerPosition {
  return { fen, source: 'local', opening: null, totalGames: 0, moves: [], topGames: [] };
}

/** A finished game's result from White's side; null while a game is unfinished. */
function outcomeOf(game: Readonly<PublicGame>): Outcome | null {
  if (game.status.phase === 'playing') return null;
  if (game.status.winner === 'white') return 'white';
  if (game.status.winner === 'black') return 'black';
  return 'draw';
}

/** The move a saved game plays from `target`, or null when it never reaches it. */
function continuationAt(
  game: Readonly<PublicGame>,
  target: string
): { readonly uci: string; readonly san: string } | null {
  let chess: Chess;
  try {
    chess = new Chess(game.initialFen);
  } catch {
    return null;
  }
  for (const move of game.moves) {
    if (normalizeFen(chess.fen()) === target) {
      return { uci: `${move.from}${move.to}${move.promotion ?? ''}`, san: move.san };
    }
    try {
      chess.move(move.san);
    } catch {
      return null;
    }
  }
  return null;
}

function yearOf(timestamp: number): number | null {
  return timestamp > 0 ? new Date(timestamp).getUTCFullYear() : null;
}

function monthOf(timestamp: number): string | null {
  if (timestamp <= 0) return null;
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function tallyFor(
  previous: Readonly<MoveTally> | undefined,
  san: string,
  outcome: Outcome
): MoveTally {
  return {
    san: previous?.san ?? san,
    white: (previous?.white ?? 0) + (outcome === 'white' ? 1 : 0),
    draws: (previous?.draws ?? 0) + (outcome === 'draw' ? 1 : 0),
    black: (previous?.black ?? 0) + (outcome === 'black' ? 1 : 0)
  };
}

function averageRating(matches: readonly Match[]): number | null {
  let sum = 0;
  let count = 0;
  for (const match of matches) {
    for (const seat of [match.game.seats.white, match.game.seats.black]) {
      if (seat.rating !== undefined && Number.isFinite(seat.rating) && seat.rating > 0) {
        sum += seat.rating;
        count += 1;
      }
    }
  }
  return count > 0 ? Math.round(sum / count) : null;
}

function topGameFor(match: Readonly<Match>): ExplorerGame {
  const { game } = match;
  return {
    id: game.id,
    uci: match.uci,
    whiteName: game.seats.white.name,
    whiteRating: game.seats.white.rating ?? null,
    blackName: game.seats.black.name,
    blackRating: game.seats.black.rating ?? null,
    winner: game.status.winner,
    year: yearOf(game.createdAt),
    month: monthOf(game.createdAt)
  };
}

/**
 * Aggregate saved finished games that pass through the position `fen`. A game
 * counts at its first visit to the position (so a repeated position is not
 * counted twice), and each match records the continuation it played from there.
 */
export function localExplorer(games: readonly PublicGame[], fen: string): ExplorerPosition {
  const target = normalizeFen(fen);
  if (target === null) return emptyPosition(fen);

  const matches: Match[] = [];
  let tallies = new Map<string, MoveTally>();
  for (const game of games) {
    const outcome = outcomeOf(game);
    if (outcome === null) continue;
    const continuation = continuationAt(game, target);
    if (continuation === null) continue;
    matches.push({ game, uci: continuation.uci, san: continuation.san, outcome });
    tallies = new Map(tallies).set(
      continuation.uci,
      tallyFor(tallies.get(continuation.uci), continuation.san, outcome)
    );
  }

  const meanRating = averageRating(matches);
  const moves: ExplorerMove[] = [...tallies.entries()]
    .map(([uci, tally]) =>
      explorerMove({
        uci,
        san: tally.san,
        white: tally.white,
        draws: tally.draws,
        black: tally.black,
        averageRating: meanRating
      })
    )
    .toSorted((left, right) => right.games - left.games || left.san.localeCompare(right.san));
  const topGames = matches
    .toSorted((left, right) => right.game.updatedAt - left.game.updatedAt)
    .slice(0, TOP_GAMES)
    .map((match) => topGameFor(match));

  return {
    fen: target,
    source: 'local',
    opening: null,
    totalGames: matches.length,
    moves,
    topGames
  };
}
