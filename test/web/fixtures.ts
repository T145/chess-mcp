/**
 * Builders for the shared shapes the web helpers read.
 *
 * The API sends these objects over the wire, so a test that exercises one
 * decision in a component or helper should not have to spell out thirty
 * unrelated fields. Each builder fills a valid default and lets the test
 * override the one field it cares about.
 */
import type { Course, CourseOpening } from '../../src/shared/course.js';
import type { AnalysisLine, PositionAnalysis } from '../../src/shared/analysis.js';
import type {
  Color,
  MoveQuality,
  MoveRecord,
  MoveReview,
  PlatformGamePreview,
  PublicGame,
  PublicSeat,
  ReviewSummary
} from '../../src/shared/protocol.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The FEN after 1. e4 e5 2. Nf3, computed with chess.js rather than by hand. */
export const E4_E5_NF3_FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';

export function seat(kind: PublicSeat['kind'], name: string, rating?: number): PublicSeat {
  return { kind, name, ...(rating === undefined ? {} : { rating }) };
}

export function record(san: string, from: string, to: string, color: Color): MoveRecord {
  return { san, from, to, color };
}

type GameOverrides = Omit<Partial<PublicGame>, 'seats'> & {
  readonly seats?: Partial<Record<Color, PublicSeat>>;
};

/** A live untimed game with two named humans, unless the test says otherwise. */
export function publicGame(overrides: Readonly<GameOverrides> = {}): PublicGame {
  const { seats, ...rest } = overrides;
  return {
    id: 'game-1',
    initialFen: START_FEN,
    fen: START_FEN,
    turn: 'white',
    inCheck: false,
    status: { phase: 'playing', winner: null, reason: '' },
    seats: {
      white: seats?.white ?? seat('human', 'Alice'),
      black: seats?.black ?? seat('human', 'Bob')
    },
    moves: [],
    lastMove: null,
    drawOffer: null,
    legalMoves: [],
    pgn: '',
    clock: null,
    createdAt: 0,
    updatedAt: 0,
    ...rest
  };
}

/** One finished Lichess game in the import menu, with its PGN-derived details. */
export function platformGame(
  overrides: Readonly<Partial<PlatformGamePreview>> = {}
): PlatformGamePreview {
  return {
    id: 'remote-1',
    platform: 'lichess',
    white: 'Alice',
    black: 'DrNykterstein',
    whiteRating: 2300,
    blackRating: 3195,
    whiteAvatarUrl: null,
    blackAvatarUrl: null,
    result: '0-1',
    playedAt: 1_767_355_200_000,
    timeClass: 'blitz',
    opening: "King's Pawn Game",
    moveCount: 4,
    termination: 'Resignation',
    whiteRatingDiff: 8,
    blackRatingDiff: -8,
    url: 'https://lichess.org/remote-1',
    fen: 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4',
    importedGameId: null,
    ...overrides
  };
}

export function moveReview(overrides: Readonly<Partial<MoveReview>> = {}): MoveReview {
  return {
    ply: 1,
    color: 'white',
    san: 'e4',
    uci: 'e2e4',
    quality: 'best',
    evalBeforeCp: 0,
    evalAfterCp: 20,
    cpLoss: 0,
    winBefore: 50,
    winAfter: 52,
    accuracy: 100,
    bestMoveUci: 'e2e4',
    bestMoveSan: 'e4',
    pv: [],
    depth: 12,
    ...overrides
  };
}

const NO_COUNTS: Readonly<Record<MoveQuality, number>> = {
  book: 0,
  ingenious: 0,
  brilliant: 0,
  great: 0,
  best: 0,
  excellent: 0,
  tricky: 0,
  good: 0,
  inaccuracy: 0,
  mistake: 0,
  miss: 0,
  blunder: 0,
  forced: 0
};

export function reviewSummary(overrides: Readonly<Partial<ReviewSummary>> = {}): ReviewSummary {
  return {
    version: 1,
    gameId: 'game-1',
    moveCount: 1,
    engineName: 'Stockfish',
    depth: 12,
    createdAt: 0,
    durationMs: 10,
    accuracy: { white: 90, black: 85 },
    counts: { white: { ...NO_COUNTS }, black: { ...NO_COUNTS } },
    evalGraph: [0, 20],
    moves: [moveReview()],
    ...overrides
  };
}

export function course(overrides: Readonly<Partial<Course>> = {}): Course {
  return {
    id: 'course-1',
    title: 'Opening course',
    side: 'white',
    opening: null,
    author: { kind: 'llm', name: 'Agent' },
    status: 'ready',
    chapters: [],
    lessons: [],
    quizzes: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  };
}

export function courseOpening(
  name: string,
  moves: readonly string[] = [],
  eco = 'C20'
): CourseOpening {
  return { eco, name, moves };
}

export function analysisLine(overrides: Readonly<Partial<AnalysisLine>> = {}): AnalysisLine {
  return { multipv: 1, cp: 31, mate: null, pv: ['e2e4'], ...overrides };
}

export function positionAnalysis(
  overrides: Readonly<Partial<PositionAnalysis>> = {}
): PositionAnalysis {
  return {
    fen: START_FEN,
    turn: 'white',
    engineName: 'Stockfish',
    depth: 16,
    finished: null,
    lines: [
      analysisLine({ multipv: 1, cp: 31, pv: ['e2e4', 'e7e5', 'g1f3'] }),
      analysisLine({ multipv: 2, cp: 20, pv: ['d2d4', 'd7d5'] })
    ],
    ...overrides
  };
}
