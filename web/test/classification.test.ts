import { describe, expect, it } from 'vitest';

import type { PositionAnalysis } from '../../src/shared/analysis';
import { MATE_CP } from '../../src/shared/eval';
import { START_FEN, analysisLine, positionAnalysis } from '../../test/web/fixtures.js';
import {
  classificationSentence,
  classifyPlayedMove,
  toPositionEval,
  withBookVerdict
} from '../src/lib/classification';

const AFTER_F3 = 'rnbqkbnr/pppppppp/8/8/8/5P2/PPPPP1PP/RNBQKBNR b KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

/** A verdict for the side to move, as the analysis stream sends it. */
function verdict(
  fen: string,
  turn: PositionAnalysis['turn'],
  cp: number,
  pv: readonly string[],
  depth = 16
): PositionAnalysis {
  return positionAnalysis({
    fen,
    turn,
    depth,
    lines: [analysisLine({ cp, pv })]
  });
}

describe('move classification', { tags: ['unit'] }, () => {
  it('reads the engine snapshot as a position evaluation', () => {
    const evalResult = toPositionEval(
      positionAnalysis({
        fen: START_FEN,
        depth: 14,
        lines: [
          analysisLine({ multipv: 1, cp: 31, pv: ['e2e4', 'e7e5'] }),
          analysisLine({ multipv: 2, cp: 20, pv: ['d2d4'] })
        ]
      })
    );

    expect(evalResult).toEqual({
      bestMoveUci: 'e2e4',
      depth: 14,
      lines: [
        { multipv: 1, cp: 31, mate: null, pv: ['e2e4', 'e7e5'], depth: 14, bound: false },
        { multipv: 2, cp: 20, mate: null, pv: ['d2d4'], depth: 14, bound: false }
      ]
    });
  });

  it('labels the engine’s own choice as best', () => {
    const result = classifyPlayedMove({
      move: { san: 'e4', from: 'e2', to: 'e4', color: 'white' },
      beforeFen: START_FEN,
      afterFen: AFTER_E4,
      before: verdict(START_FEN, 'white', 31, ['e2e4', 'e7e5']),
      after: verdict(AFTER_E4, 'black', -20, ['e7e5', 'g1f3'])
    });

    expect(result).toMatchObject({ quality: 'best', san: 'e4', evalBeforeCp: 31, evalAfterCp: 20 });
    expect(result?.bestMoveSan).toBe('e4');
  });

  it('labels a move that drops a winning position as a blunder', () => {
    const result = classifyPlayedMove({
      move: { san: 'f3', from: 'f2', to: 'f3', color: 'white' },
      beforeFen: START_FEN,
      afterFen: AFTER_F3,
      before: verdict(START_FEN, 'white', 20, ['e2e4', 'e7e5']),
      after: verdict(AFTER_F3, 'black', 300, ['e7e5', 'g1f3'])
    });

    expect(result).toMatchObject({ quality: 'blunder', bestMoveSan: 'e4' });
  });

  it('overrides the engine verdict with book when the move follows theory', () => {
    const base = classifyPlayedMove({
      move: { san: 'e4', from: 'e2', to: 'e4', color: 'white' },
      beforeFen: START_FEN,
      afterFen: AFTER_E4,
      before: verdict(START_FEN, 'white', 31, ['e2e4', 'e7e5']),
      after: verdict(AFTER_E4, 'black', -20, ['e7e5', 'g1f3'])
    });
    if (base === null) throw new Error('Expected a verdict for the played move');

    expect(base.quality).toBe('best');
    expect(withBookVerdict(base, true)).toEqual({ ...base, quality: 'book' });
    expect(withBookVerdict(base, false)).toBe(base);
    expect(withBookVerdict(null, true)).toBeNull();
    expect(withBookVerdict({ ...base, quality: 'forced' }, true)?.quality).toBe('forced');
  });

  it('handles a mating move without an analysis of the final position', () => {
    const beforeFen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
    const mateFen = 'R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1';
    const result = classifyPlayedMove({
      move: { san: 'Ra8#', from: 'a1', to: 'a8', color: 'white' },
      beforeFen,
      afterFen: mateFen,
      before: verdict(beforeFen, 'white', MATE_CP - 1, ['a1a8']),
      after: positionAnalysis({
        fen: mateFen,
        turn: 'black',
        depth: 0,
        finished: 'checkmate',
        lines: []
      })
    });

    expect(result).not.toBeNull();
    expect(result?.evalAfterCp).toBe(MATE_CP);
  });

  it('leaves a move unlabelled when the before position had no lines', () => {
    const result = classifyPlayedMove({
      move: { san: 'e4', from: 'e2', to: 'e4', color: 'white' },
      beforeFen: START_FEN,
      afterFen: AFTER_E4,
      before: null,
      after: verdict(AFTER_E4, 'black', -20, ['e7e5'])
    });

    expect(result).toBeNull();
  });

  it('phrases each verdict as a sentence', () => {
    expect(classificationSentence('d4', 'book')).toBe('d4 is a book move');
    expect(classificationSentence('e4', 'best')).toBe('e4 is best');
    expect(classificationSentence('Qh5', 'blunder')).toBe('Qh5 is a blunder');
    expect(classificationSentence('Nf3', 'great')).toBe('Nf3 is a great move');
  });
});
