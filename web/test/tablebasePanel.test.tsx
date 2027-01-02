import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TablebaseProbe, TablebaseResponse } from '../../src/shared/tablebase';
import { TablebasePanel } from '../src/components/analysis/TablebasePanel';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const ENDGAME_FEN = '8/8/8/8/8/2K5/4P3/7k w - - 0 1';
const BLACK_TO_MOVE_FEN = '8/8/8/8/8/2K5/4P3/7k b - - 0 1';

const mocks = vi.hoisted(() => ({
  getTablebase: vi.fn<(fen: string) => Promise<TablebaseResponse>>()
}));

vi.mock('../src/lib/api', () => ({
  api: {
    getTablebase: mocks.getTablebase
  }
}));

function probe(overrides: Readonly<Partial<TablebaseProbe>> = {}): TablebaseProbe {
  return {
    fen: ENDGAME_FEN,
    pieces: 3,
    category: 'win',
    dtz: 1,
    dtm: 21,
    checkmate: false,
    stalemate: false,
    insufficientMaterial: false,
    moves: [
      {
        uci: 'e2e4',
        san: 'e4',
        category: 'loss',
        dtz: -2,
        dtm: -20,
        zeroing: true,
        checkmate: false
      },
      {
        uci: 'c3d2',
        san: 'Kd2',
        category: 'draw',
        dtz: 0,
        dtm: 0,
        zeroing: false,
        checkmate: false
      }
    ],
    ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getTablebase.mockResolvedValue({ tablebase: probe() });
});

describe('TablebasePanel', { tags: ['component'] }, () => {
  it('shows the verdict and ranked moves, and plays a clicked move', async () => {
    const onPlayUci = vi.fn<(uci: string) => void>();
    render(<TablebasePanel fen={ENDGAME_FEN} onPlayUci={onPlayUci} />);

    expect(await screen.findByText('White wins · category win · DTZ 1 · DTM 21')).toBeTruthy();
    expect(screen.getByText('3 pieces')).toBeTruthy();
    expect(screen.getByText('win · DTZ 2 · DTM 20')).toBeTruthy();
    expect(screen.getByText('draw · DTZ 0 · DTM 0')).toBeTruthy();
    expect(mocks.getTablebase).toHaveBeenCalledWith(ENDGAME_FEN);

    const e4 = screen.getByRole('button', { name: /e4/u });
    fireEvent.click(e4);
    expect(onPlayUci).toHaveBeenCalledWith('e2e4');

    const kd2 = screen.getByRole('button', { name: /K d2/u });
    fireEvent.click(kd2);
    expect(onPlayUci).toHaveBeenLastCalledWith('c3d2');
  });

  it('reads the category from the side to move', async () => {
    mocks.getTablebase.mockResolvedValue({
      tablebase: probe({ fen: BLACK_TO_MOVE_FEN, category: 'loss' })
    });
    render(<TablebasePanel fen={BLACK_TO_MOVE_FEN} onPlayUci={() => {}} />);

    expect(await screen.findByText('White wins · category loss · DTZ 1 · DTM 21')).toBeTruthy();
  });

  it('shows a draw verdict', async () => {
    mocks.getTablebase.mockResolvedValue({
      tablebase: probe({ category: 'draw', dtz: 0, dtm: 0, moves: [] })
    });
    render(<TablebasePanel fen={ENDGAME_FEN} onPlayUci={() => {}} />);

    expect(await screen.findByText('Draw · category draw · DTZ 0 · DTM 0')).toBeTruthy();
  });

  it('renders nothing and does not probe when there are more than seven pieces', () => {
    render(<TablebasePanel fen={START_FEN} onPlayUci={() => {}} />);

    expect(screen.queryByRole('region', { name: 'Tablebase' })).toBeNull();
    expect(mocks.getTablebase).not.toHaveBeenCalled();
  });

  it('shows a loading line, then an error when the probe fails', async () => {
    const pending: { settle: ((value: TablebaseResponse) => void) | null } = { settle: null };
    mocks.getTablebase.mockImplementation(
      () =>
        new Promise<TablebaseResponse>((resolve) => {
          pending.settle = resolve;
        })
    );
    render(<TablebasePanel fen={ENDGAME_FEN} onPlayUci={() => {}} />);
    expect(screen.getByText('Probing the tablebase…')).toBeTruthy();
    pending.settle?.({ tablebase: probe() });
    expect(await screen.findByText(/White wins/u)).toBeTruthy();

    mocks.getTablebase.mockRejectedValueOnce(new Error('Request failed (400)'));
    render(<TablebasePanel fen={ENDGAME_FEN} onPlayUci={() => {}} />);
    expect(await screen.findByText('Request failed (400)')).toBeTruthy();
  });
});
