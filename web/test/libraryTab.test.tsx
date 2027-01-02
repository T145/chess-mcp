import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  AnalysisCollection,
  AnalysisCollectionListResponse,
  AnalysisCollectionResponse,
  SavedAnalysis,
  SavedAnalysisListResponse,
  SavedAnalysisResponse
} from '../../src/shared/analysisLibrary';
import { LibraryTab } from '../src/components/analysis/LibraryTab';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const mocks = vi.hoisted(() => ({
  listAnalyses: vi.fn<() => Promise<SavedAnalysisListResponse>>(),
  updateAnalysis:
    vi.fn<
      (
        id: string,
        body: Readonly<{ name?: string; collectionId?: string | null }>
      ) => Promise<SavedAnalysisResponse>
    >(),
  deleteAnalysis: vi.fn<(id: string) => Promise<{ ok: true }>>(),
  listCollections: vi.fn<() => Promise<AnalysisCollectionListResponse>>(),
  createCollection: vi.fn<(name: string) => Promise<AnalysisCollectionResponse>>(),
  renameCollection: vi.fn<(id: string, name: string) => Promise<AnalysisCollectionResponse>>(),
  deleteCollection: vi.fn<(id: string) => Promise<{ ok: true }>>(),
  downloadText: vi.fn<(filename: string, text: string, mime: string) => void>()
}));

vi.mock('../src/lib/api', () => ({
  api: {
    listAnalyses: mocks.listAnalyses,
    updateAnalysis: mocks.updateAnalysis,
    deleteAnalysis: mocks.deleteAnalysis,
    listCollections: mocks.listCollections,
    createCollection: mocks.createCollection,
    renameCollection: mocks.renameCollection,
    deleteCollection: mocks.deleteCollection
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
    collectionId: null,
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
    ...overrides
  };
}

function collection(overrides: Readonly<Partial<AnalysisCollection>> = {}): AnalysisCollection {
  return {
    id: 'col00001',
    name: 'Openings',
    analysisCount: 0,
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
    ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAnalyses.mockResolvedValue({ analyses: [savedAnalysis()] });
  mocks.listCollections.mockResolvedValue({ collections: [] });
  mocks.updateAnalysis.mockImplementation((id, body) =>
    Promise.resolve({
      analysis: {
        ...savedAnalysis({ id }),
        ...(body.name === undefined ? {} : { name: body.name }),
        ...(body.collectionId === undefined ? {} : { collectionId: body.collectionId })
      }
    })
  );
  mocks.deleteAnalysis.mockResolvedValue({ ok: true });
  mocks.createCollection.mockImplementation((name) =>
    Promise.resolve({ collection: collection({ id: 'col-new1', name }) })
  );
  mocks.renameCollection.mockImplementation((id, name) =>
    Promise.resolve({ collection: collection({ id, name }) })
  );
  mocks.deleteCollection.mockResolvedValue({ ok: true });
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

  it('creates a collection and shows it as a filter', async () => {
    render(<LibraryTab onLoad={() => {}} />);
    await screen.findByText('Opening prep');

    const input = screen.getByRole('textbox', { name: 'New collection name' });
    fireEvent.change(input, { target: { value: 'Openings' } });
    fireEvent.click(screen.getByRole('button', { name: 'New collection' }));

    await waitFor(() => {
      expect(mocks.createCollection).toHaveBeenCalledWith('Openings');
    });
    expect(await screen.findByRole('button', { name: 'Openings 0' })).toBeTruthy();
    expect(input).toHaveProperty('value', '');
  });

  it('filters analyses by collection and uncollected', async () => {
    const openings = collection({ id: 'col00001', name: 'Openings' });
    const endgames = collection({ id: 'col00002', name: 'Endgames' });
    mocks.listCollections.mockResolvedValue({ collections: [openings, endgames] });
    mocks.listAnalyses.mockResolvedValue({
      analyses: [
        savedAnalysis({ id: 'a1', name: 'Ruy Lopez', collectionId: openings.id }),
        savedAnalysis({
          id: 'a2',
          name: 'Rook endgame',
          moves: [{ uci: 'e2e4', san: 'e4' }],
          collectionId: endgames.id
        }),
        savedAnalysis({ id: 'a3', name: 'Loose line', collectionId: null })
      ]
    });
    render(<LibraryTab onLoad={() => {}} />);
    await screen.findByText('Ruy Lopez');

    fireEvent.click(screen.getByRole('button', { name: 'Openings 1' }));
    expect(screen.getByText('Ruy Lopez')).toBeTruthy();
    expect(screen.queryByText('Rook endgame')).toBeNull();
    expect(screen.queryByText('Loose line')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Uncollected 1' }));
    expect(screen.queryByText('Ruy Lopez')).toBeNull();
    expect(screen.getByText('Loose line')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'All 3' }));
    expect(screen.getByText('Ruy Lopez')).toBeTruthy();
    expect(screen.getByText('Rook endgame')).toBeTruthy();
    expect(screen.getByText('Loose line')).toBeTruthy();
  });

  it('assigns an analysis to a collection from its selector', async () => {
    const openings = collection({ id: 'col00001', name: 'Openings' });
    mocks.listCollections.mockResolvedValue({ collections: [openings] });
    render(<LibraryTab onLoad={() => {}} />);
    await screen.findByText('Opening prep');

    const select = screen.getByRole('combobox', { name: 'Collection for Opening prep' });
    expect(select).toHaveProperty('value', '');
    fireEvent.change(select, { target: { value: openings.id } });

    await waitFor(() => {
      expect(mocks.updateAnalysis).toHaveBeenCalledWith('abc12345', {
        collectionId: openings.id
      });
    });
    await waitFor(() => {
      expect(select).toHaveProperty('value', openings.id);
    });
    expect(screen.getByRole('button', { name: 'Openings 1' })).toBeTruthy();
  });

  it('renames and deletes a collection while keeping its analyses', async () => {
    const openings = collection({ id: 'col00001', name: 'Openings' });
    mocks.listCollections.mockResolvedValue({ collections: [openings] });
    mocks.listAnalyses.mockResolvedValue({
      analyses: [savedAnalysis({ collectionId: openings.id })]
    });
    render(<LibraryTab onLoad={() => {}} />);
    await screen.findByText('Opening prep');

    fireEvent.click(screen.getByRole('button', { name: 'Openings 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename collection' }));
    const nameInput = screen.getByRole('textbox', { name: 'Collection name' });
    expect(nameInput).toHaveProperty('value', 'Openings');
    fireEvent.change(nameInput, { target: { value: 'Sicilian' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));

    await waitFor(() => {
      expect(mocks.renameCollection).toHaveBeenCalledWith('col00001', 'Sicilian');
    });
    expect(await screen.findByRole('button', { name: 'Sicilian 1' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Delete collection' }));

    await waitFor(() => {
      expect(mocks.deleteCollection).toHaveBeenCalledWith('col00001');
    });
    // The analysis is still there, now uncollected.
    expect(screen.getByText('Opening prep')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Sicilian/u })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Collection for Opening prep' })).toHaveProperty(
      'value',
      ''
    );
    expect(screen.getByRole('button', { name: 'All 1' })).toBeTruthy();
  });

  it('shows an error from a failed collection action', async () => {
    mocks.createCollection.mockRejectedValueOnce(
      new Error('A collection named "Openings" already exists.')
    );
    render(<LibraryTab onLoad={() => {}} />);
    await screen.findByText('Opening prep');

    fireEvent.change(screen.getByRole('textbox', { name: 'New collection name' }), {
      target: { value: 'Openings' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'New collection' }));

    expect(await screen.findByText('A collection named "Openings" already exists.')).toBeTruthy();
  });
});
