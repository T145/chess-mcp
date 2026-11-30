import type { CourseColor, CreateCourseRequest } from '../../../src/shared/course';
import {
  firstBookDeviationPly,
  formatSanLine,
  lastBookPly,
  openingSide,
  type BookPly
} from '../../../src/shared/openings';
import type { OpeningInfo, PublicGame, ReviewSummary } from '../../../src/shared/protocol';
import { describeStatus, seatLabel } from './status';

/** The description limit enforced by the course API. */
const MAX_DESCRIPTION = 4_000;
/** The title limit enforced by the course API. */
const MAX_TITLE = 120;

export interface GameCourseInput {
  readonly game: PublicGame;
  /** The deepest opening named in the game; the course is seeded from it. */
  readonly opening: OpeningInfo;
  readonly bookPlies: readonly BookPly[];
  /** The seat the viewer holds, when they have one. */
  readonly side: CourseColor | null;
  readonly authorName: string;
  /** The finished-game engine review, when it has completed. */
  readonly review?: ReviewSummary | null;
}

/** The engine's accuracy and error counts, plus the costliest moves and their best alternative. */
function analysisLines(review: Readonly<ReviewSummary>): string[] {
  const errors = (color: 'white' | 'black'): string => {
    const counts = review.counts[color];
    return `${counts.mistake} ${counts.mistake === 1 ? 'mistake' : 'mistakes'}, ` +
      `${counts.miss} ${counts.miss === 1 ? 'miss' : 'misses'}, ` +
      `${counts.blunder} ${counts.blunder === 1 ? 'blunder' : 'blunders'}`;
  };

  const lines = [
    `Engine analysis (depth ${review.depth}): White ${
      review.accuracy.white.toFixed(1)
    }% accuracy, Black ${review.accuracy.black.toFixed(1)}% accuracy.`,
    `Errors: White ${errors('white')}; Black ${errors('black')}.`
  ];

  const moments = review.moves
    .filter(
      (move) =>
        move.quality === 'inaccuracy' ||
        move.quality === 'mistake' ||
        move.quality === 'miss' ||
        move.quality === 'blunder'
    )
    .toSorted((a, b) => b.cpLoss - a.cpLoss)
    .slice(0, 5);
  if (moments.length > 0) {
    lines.push(
      'Key moments (played move, engine best move, and what the mistake cost):',
      ...moments.map((move) => {
        const best = move.bestMoveSan ? `; best was ${move.bestMoveSan}` : '';
        return (
          `- Ply ${move.ply}: ${move.color} played ${move.san} (${move.quality}, ` +
          `lost ${(move.cpLoss / 100).toFixed(1)} pawns${best}).`
        );
      })
    );
  }

  return lines;
}

/**
 * A course created straight from a game only stores its seed: the opening line
 * the game actually followed and a description of the game around it. Lessons
 * are still written by the authoring agent, which can read this context back
 * with get_course. Keeping the played prefix (rather than the catalog line)
 * means the course mirrors what both players did.
 */
export function courseFromGame(input: Readonly<GameCourseInput>): CreateCourseRequest {
  const { game, opening, bookPlies, side, authorName, review } = input;
  const bookPly = lastBookPly(bookPlies);
  const moves =
    bookPly === null
      ? []
      : game.moves.slice(0, bookPly).map((move) => move.san);

  const lines = [
    `Seeded from game ${game.id}.`,
    `${seatLabel(game.seats.white)} (White) vs ${seatLabel(game.seats.black)} (Black) — ${describeStatus(game)}.`
  ];

  if (moves.length > 0) {
    const deviationPly = firstBookDeviationPly(bookPlies);
    const deviation = deviationPly === null ? null : game.moves[deviationPly - 1];
    lines.push(
      `Opening: ${opening.name} (${opening.eco}).`,
      `Theory played: ${formatSanLine(moves)}.`,
      deviation
        ? `The game left the opening book at ply ${deviationPly} with ${deviation.san}.`
        : 'The game stayed in the opening book.'
    );
  } else {
    lines.push(`Opening: ${opening.name} (${opening.eco}).`);
  }

  if (game.moves.length > 0) {
    // The whole move list goes here, before the (unbounded) analysis text, so the
    // 4,000-character cap can never cut the literal line an author must replay.
    // The raw PGN is deliberately not copied: it carries a paragraph of notes per
    // move, and its comments used to push the remaining moves past the cap.
    lines.push(
      '',
      `Game moves (${game.moves.length} plies) — the literal line to follow in the lessons:`,
      formatSanLine(game.moves.map((move) => move.san))
    );
  }

  if (review) lines.push('', ...analysisLines(review));

  return {
    name: authorName,
    side: side ?? openingSide(opening.name, moves),
    title: `${opening.name} — game ${game.id}`.slice(0, MAX_TITLE),
    description: lines.join('\n').slice(0, MAX_DESCRIPTION),
    opening: moves.length > 0 ? { eco: opening.eco, name: opening.name, moves } : null
  };
}
