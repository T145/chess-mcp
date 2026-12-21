import { parseLichessCsvLine, toStoredPuzzle, type StoredPuzzle } from '../src/puzzles/core.js';
import type { PuzzleStatus, PuzzleView } from '../src/shared/puzzles.js';

/** Lichess puzzle `00sHx` (1760, mate in 2): two solver moves after the setup move. */
export const SAMPLE =
  '00sHx,q3k1nr/1pp1nQpp/3p4/1P2p3/4P3/B1PP1b2/B5PP/5K2 b k - 0 17,e8d7 a2e6 d7d8 f7f8,1760,80,83,72,mate mateIn2 middlegame short,https://lichess.org/yyznGmXs/black#34,Italian_Game Italian_Game_Classical_Variation,';

/** The sample row as stored in the puzzle index. */
export function samplePuzzle(): StoredPuzzle {
  const row = parseLichessCsvLine(SAMPLE);
  if (!row) throw new Error('sample row did not parse');
  const puzzle = toStoredPuzzle(row);
  if (!puzzle) throw new Error('sample row did not convert');
  return puzzle;
}

/** The safe solver view a fake puzzle service serves. */
export const PUZZLE: PuzzleView = {
  id: 'p1',
  fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
  solverColor: 'white',
  rating: 800,
  themes: ['mateIn1', 'backRankMate'],
  openingTags: [],
  gameUrl: null,
  lastMove: { from: 'e8', to: 'd7' },
  source: 'lichess'
};

/** Status a fake puzzle service reports once its index is ready. */
export const READY: PuzzleStatus = {
  phase: 'ready',
  count: 1,
  source: {
    name: 'Test puzzles',
    license: 'CC0-1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sourceUrl: 'https://example.com'
  },
  error: null,
  progress: null
};
