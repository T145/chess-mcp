import { describe, expect, it } from 'vitest';

import { MATE_CP } from '../../src/shared/eval';
import { START_FEN, positionAnalysis } from '../../test/web/fixtures.js';
import {
  ANALYSIS_START_FEN,
  analysisPgn,
  engineArrow,
  fenTurn,
  parseUciMove,
  playMove,
  positionEvalCp,
  positionFen,
  replayMoves,
  variationTokens
} from '../src/lib/analysis';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('analysis board helpers', { tags: ['unit'] }, () => {
  it('records a played move with the position it reaches', () => {
    const move = playMove(START_FEN, { from: 'e2', to: 'e4' });

    expect(move).toEqual({
      san: 'e4',
      from: 'e2',
      to: 'e4',
      color: 'white',
      fen: AFTER_E4
    });
    expect(playMove(START_FEN, { from: 'e2', to: 'e5' })).toBeNull();
    expect(ANALYSIS_START_FEN).toBe(START_FEN);
  });

  it('replays a SAN line and stops at the first illegal move', () => {
    const history = replayMoves(START_FEN, [
      { san: 'e4' },
      { san: 'e5' },
      { san: 'Nf3' },
      { san: 'Bc4' },
      { san: 'Bc5' }
    ]);

    expect(history.map((move) => move.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(history[2]?.color).toBe('white');
    expect(history[2]?.fen).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2');
  });

  it('resolves the FEN at any ply of the line', () => {
    const history = replayMoves(START_FEN, [{ san: 'e4' }, { san: 'e5' }]);

    expect(positionFen(START_FEN, history, 0)).toBe(START_FEN);
    expect(positionFen(START_FEN, history, 1)).toBe(AFTER_E4);
    expect(positionFen(START_FEN, history, 2)).toBe(
      'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    );
    expect(positionFen(START_FEN, history, 9)).toBe(history[1]?.fen);
  });

  it('exports the line as PGN movetext without placeholder headers', () => {
    const history = replayMoves(START_FEN, [{ san: 'e4' }, { san: 'e5' }, { san: 'Nf3' }]);

    expect(analysisPgn(START_FEN, history)).toBe('1. e4 e5 2. Nf3 *');
    expect(analysisPgn(START_FEN, [])).toBe('*');
  });

  it('keeps SetUp/FEN headers when the line starts from a custom FEN', () => {
    const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    const history = replayMoves(fen, [{ san: 'e4' }]);

    expect(analysisPgn(fen, history)).toBe(`[SetUp "1"]\n[FEN "${fen}"]\n\n1. e4 *`);
  });

  it('parses UCI moves from a book or engine line', () => {
    expect(parseUciMove('e2e4')).toEqual({ from: 'e2', to: 'e4' });
    expect(parseUciMove('e7e8q')).toEqual({ from: 'e7', to: 'e8', promotion: 'q' });
    expect(parseUciMove('e7e8k')).toBeNull();
    expect(parseUciMove('')).toBeNull();
  });

  it('points the board arrow at the best line’s first move', () => {
    expect(engineArrow(positionAnalysis())).toEqual({ from: 'e2', to: 'e4' });
    expect(engineArrow(null)).toBeNull();
  });

  it('scores the position for White, including decided results', () => {
    expect(positionEvalCp(positionAnalysis())).toBe(31);
    expect(
      positionEvalCp(
        positionAnalysis({ turn: 'black', lines: [{ multipv: 1, cp: 40, mate: null, pv: [] }] })
      )
    ).toBe(-40);
    expect(
      positionEvalCp(positionAnalysis({ finished: 'checkmate', turn: 'white', lines: [] }))
    ).toBe(-MATE_CP);
    expect(
      positionEvalCp(positionAnalysis({ finished: 'checkmate', turn: 'black', lines: [] }))
    ).toBe(MATE_CP);
    expect(positionEvalCp(positionAnalysis({ finished: 'stalemate', lines: [] }))).toBe(0);
    expect(positionEvalCp(null)).toBeNull();
  });

  it('reads the side to move from a FEN', () => {
    expect(fenTurn(START_FEN)).toBe('white');
    expect(fenTurn(AFTER_E4)).toBe('black');
  });

  it('turns an engine variation into previewable move tokens', () => {
    const tokens = variationTokens(START_FEN, ['e2e4', 'e7e5']);

    expect(tokens.map((token) => token.san)).toEqual(['e4', 'e5']);
    expect(tokens[0]?.preview).toEqual({
      fen: AFTER_E4,
      lastMove: { san: 'e4', from: 'e2', to: 'e4', color: 'white' }
    });
    expect(tokens[1]?.preview?.lastMove).toEqual({
      san: 'e5',
      from: 'e7',
      to: 'e5',
      color: 'black'
    });
    expect(tokens[1]?.preview?.fen).toBe(
      'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    );
  });
});
