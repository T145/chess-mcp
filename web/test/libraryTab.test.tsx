import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  SavedAnalysis,
  SavedAnalysisListResponse,
  SavedAnalysisResponse
} from '../../src/shared/analysisLibrary';
import { LibraryTab } from '../src/components/analysis/LibraryTab';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const mocks = vi.hoisted(() => ({
  listAnalyses: vi.fn<() => Promise<SavedAnalysisListResponse>>(),
  updateAnalysis:
    vi.fn<(id: string, body: Readonly<{ name?: string }>) => Promise<SavedAnalysisResponse>>(),
  deleteAnalysis: vi.fn<(id: string) => Promise<{ ok: true }>>(),
  downloadText: vi.fn<(filename: string, text: string, mime: string) => void>()
}));

vi.mock('../src/lib/api', () => ({
  api: {
    listAnalyses: mocks.listAnalyses,
    updateAnalysis: mocks.updateAnalysis,
    deleteAnalysis: mocks.deleteAnalysis
  }
}));

vi.mock('../src/lib/download', () => ({
  downloadText: mocks.downloadText
}));

const UPDATED_AT = Date.UTC(2027, 0, 2);

function savedAnalysis(overrides: Readonly<Partial<SavedAnalysis>> = {}): SavedAnalysis {
  return {
    id: 'abc12345',
    name: 'Opening prep',
    startFen: START_FEN,
    moves: [
      { uci: 'e2e4', san: 'e4' },
      { uci: 'e7e5', san: 'e5' }
    ],
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
    ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAnalyses.mockResolvedValue({ analyses: [savedAnalysis()] });
  mocks.updateAnalysis.mockImplementation((id, body) =>
    Promise.resolve({ analysis: savedAnalysis({ id, ...(body.name ? { name: body.name } : {}) }) })
  );
  mocks.deleteAnalysis.mockResolvedValue({ ok: true });
});

describe('LibraryTab', { tags: ['component'] }, () => {
  it('lists saved analyses and loads one onto the board', async () => {
    const onLoad = vi.fn<(analysis: Readonly<SavedAnalysis>) => void>();
    render(<LibraryTab onLoad={onLoad} />);

    expect(await screen.findByText('Opening prep')).toBeTruthy();
    expect(screen.getByText('2 moves · 2027-01-02')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Load Opening prep' }));
    expect(onLoad).toHaveBeenCalledWith(savedAnalysis());
  });

  it('exports a saved analysis as PGN and JSON', async () => {
    render(<LibraryTab onLoad={() => {}} />);
    await screen.findByText('Opening prep');

    fireEvent.click(screen.getByRole('button', { name: 'Export Opening prep as PGN' }));
    expect(mocks.downloadText).toHaveBeenCalledWith(
      'opening-prep.pgn',
      expect.stringContaining('1. e4 e5 *'),
      'application/x-chess-pgn'
    );
    const pgn = mocks.downloadText.mock.calls[0]?.[1] ?? '';
    expect(pgn).toContain('[Event "Analysis"]');
    expect(pgn).toContain('[Date "2027.01.02"]');

    fireEvent.click(screen.getByRole('button', { name: 'Export Opening prep as JSON' }));
    expect(mocks.downloadText).toHaveBeenLastCalledWith(
      'opening-prep.json',
      expect.any(String),
      'application/json'
    );
    const json = JSON.parse(mocks.downloadText.mock.calls[1]?.[1] ?? '{}') as {
      id: string;
      name: string;
    };
    expect(json).toMatchObject({ id: 'abc12345', name: 'Opening prep' });
  });

  it('renames an analysis inline', async () => {
    render(<LibraryTab onLoad={() => {}} />);
    await screen.findByText('Opening prep');

    fireEvent.click(screen.getByRole('button', { name: 'Rename Opening prep' }));
    const input = screen.getByRole('textbox', { name: 'Analysis name' });
    expect(input).toHaveProperty('value', 'Opening prep');
    fireEvent.change(input, { target: { value: 'Sicilian line' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() => {
      expect(mocks.updateAnalysis).toHaveBeenCalledWith('abc12345', { name: 'Sicilian line' });
    });
    expect(await screen.findByText('Sicilian line')).toBeTruthy();
    expect(screen.queryByText('Opening prep')).toBeNull();
  });

  it('deletes an analysis and shows the empty state afterwards', async () => {
    render(<LibraryTab onLoad={() => {}} />);
    await screen.findByText('Opening prep');

    fireEvent.click(screen.getByRole('button', { name: 'Delete Opening prep' }));

    await waitFor(() => {
      expect(mocks.deleteAnalysis).toHaveBeenCalledWith('abc12345');
    });
    expect(await screen.findByText(/No saved analyses yet/u)).toBeTruthy();
  });

  it('shows an empty state and a listing error', async () => {
    mocks.listAnalyses.mockResolvedValueOnce({ analyses: [] });
    const { unmount } = render(<LibraryTab onLoad={() => {}} />);
    expect(await screen.findByText(/No saved analyses yet/u)).toBeTruthy();
    unmount();

    mocks.listAnalyses.mockRejectedValueOnce(new Error('Request failed (500)'));
    render(<LibraryTab onLoad={() => {}} />);
    expect(await screen.findByText('Request failed (500)')).toBeTruthy();
  });
});
