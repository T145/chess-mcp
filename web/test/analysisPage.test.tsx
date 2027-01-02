import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AnalysisRequest, PositionAnalysis } from '../../src/shared/analysis';
import type {
  AnalysisCollectionListResponse,
  CreateAnalysisRequest,
  SavedAnalysis,
  SavedAnalysisListResponse,
  SavedAnalysisResponse,
  UpdateAnalysisRequest
} from '../../src/shared/analysisLibrary';
import type { ExplorerResponse } from '../../src/shared/explorer';
import { normalizeFen, type OpeningBook } from '../../src/shared/openings';
import type { TablebaseResponse } from '../../src/shared/tablebase';
import type { EngineStatus } from '../../src/shared/protocol';
import {
  START_FEN,
  analysisLine,
  positionAnalysis,
  publicGame,
  record
} from '../../test/web/fixtures.js';
import { AnalysisPage } from '../src/components/AnalysisPage';

/**
 * The analysis page reads the live store and opening book, streams position
 * searches from the API, and draws a chessboard. All of those are boundaries,
 * so all are faked; the board is reduced to a button that plays e4 and shows
 * the quality badge it was handed.
 */
const mocks = vi.hoisted(() => ({
  state: {
    games: {},
    reviews: {},
    courses: {},
    progress: {},
    engine: null as EngineStatus | null,
    connected: true,
    loaded: true,
    coursesLoaded: true
  },
  book: null as OpeningBook | null,
  analyzePosition:
    vi.fn<
      (
        body: AnalysisRequest,
        onUpdate: (analysis: PositionAnalysis) => void,
        signal: Readonly<AbortSignal>
      ) => Promise<void>
    >(),
  installEngine: vi.fn<() => Promise<{ engine: EngineStatus }>>(),
  getExplorer: vi.fn<() => Promise<ExplorerResponse>>(),
  getTablebase: vi.fn<() => Promise<TablebaseResponse>>(),
  listAnalyses: vi.fn<() => Promise<SavedAnalysisListResponse>>(),
  createAnalysis: vi.fn<(body: CreateAnalysisRequest) => Promise<SavedAnalysisResponse>>(),
  updateAnalysis:
    vi.fn<(id: string, body: UpdateAnalysisRequest) => Promise<SavedAnalysisResponse>>(),
  deleteAnalysis: vi.fn<(id: string) => Promise<{ ok: true }>>(),
  listCollections: vi.fn<() => Promise<AnalysisCollectionListResponse>>(),
  downloadText: vi.fn<(filename: string, text: string, mime: string) => void>(),
  mergeEngine: vi.fn<(engine: EngineStatus) => void>()
}));

vi.mock('../src/lib/live', () => ({
  useLive: () => mocks.state,
  mergeEngine: mocks.mergeEngine
}));

vi.mock('../src/lib/api', () => ({
  api: {
    analyzePosition: mocks.analyzePosition,
    installEngine: mocks.installEngine,
    getExplorer: mocks.getExplorer,
    getTablebase: mocks.getTablebase,
    listAnalyses: mocks.listAnalyses,
    createAnalysis: mocks.createAnalysis,
    updateAnalysis: mocks.updateAnalysis,
    deleteAnalysis: mocks.deleteAnalysis,
    listCollections: mocks.listCollections
  }
}));

vi.mock('../src/lib/download', () => ({
  downloadText: mocks.downloadText
}));

vi.mock('../src/lib/openings', () => ({
  useOpeningBook: () => mocks.book,
  loadOpeningsBook: () => Promise.resolve()
}));

vi.mock('../src/components/Board', () => ({
  Board: ({
    onMove,
    moveQuality
  }: Readonly<{
    onMove: (move: Readonly<{ from: string; to: string }>) => void;
    moveQuality?: string | null;
  }>) => (
    <>
      <button
        type="button"
        data-testid="board"
        onClick={() => {
          onMove({ from: 'e2', to: 'e4' });
        }}
      >
        Play e4
      </button>
      <span data-testid="board-quality">{moveQuality ?? 'none'}</span>
    </>
  )
}));

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E4_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

function availableEngine(patch: Readonly<Partial<EngineStatus>> = {}): EngineStatus {
  return {
    phase: 'available',
    name: 'Stockfish',
    version: null,
    path: null,
    managed: false,
    depth: 14,
    download: null,
    error: null,
    ...patch
  };
}

/**
 * The streamed verdict for a position: from the start the engine prefers d4,
 * after 1.e4 Black prefers e5, and elsewhere White is worse.
 */
function analysisFor(fen: string): PositionAnalysis {
  if (fen === START_FEN) {
    return positionAnalysis({
      lines: [
        analysisLine({ multipv: 1, cp: 31, pv: ['d2d4', 'd7d5', 'c2c4'] }),
        analysisLine({ multipv: 2, cp: 20, pv: ['e2e4', 'e7e5'] }),
        analysisLine({ multipv: 3, cp: 15, pv: ['g1f3', 'd7d5'] }),
        analysisLine({ multipv: 4, cp: 10, pv: ['c2c4', 'e7e5'] }),
        analysisLine({ multipv: 5, cp: 5, pv: ['g2g3', 'd7d5'] })
      ]
    });
  }
  if (fen === AFTER_E4) {
    return positionAnalysis({
      fen,
      turn: 'black',
      lines: [analysisLine({ cp: -20, pv: ['e7e5', 'g1f3'] })]
    });
  }
  return positionAnalysis({
    fen,
    turn: 'white',
    lines: [analysisLine({ cp: -35, pv: ['g1f3', 'b8c6'] })]
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.state.games = {};
  mocks.state.engine = availableEngine();
  mocks.book = null;
  mocks.analyzePosition.mockImplementation(async (body, onUpdate) => {
    await Promise.resolve();
    const base = analysisFor(body.fen);
    onUpdate({ ...base, lines: base.lines.slice(0, body.multipv ?? 3) });
  });
  mocks.installEngine.mockResolvedValue({ engine: availableEngine({ version: 'Stockfish 19' }) });
  mocks.getExplorer.mockResolvedValue({
    masters: null,
    local: {
      fen: START_FEN,
      source: 'local',
      opening: null,
      totalGames: 0,
      moves: [],
      topGames: []
    },
    error: null
  });
  mocks.getTablebase.mockResolvedValue({ tablebase: null });
  mocks.listAnalyses.mockResolvedValue({ analyses: [] });
  const sans: Readonly<Record<string, string>> = { e2e4: 'e4', e7e5: 'e5' };
  mocks.createAnalysis.mockImplementation((body) =>
    Promise.resolve({
      analysis: {
        id: 'abc12345',
        name: body.name ?? 'Analysis 2027-01-01',
        startFen: body.startFen,
        moves: body.moves.map((move) => ({
          uci: move.uci,
          san: sans[move.uci] ?? move.uci
        })),
        collectionId: body.collectionId ?? null,
        createdAt: 1,
        updatedAt: 1
      }
    })
  );
  mocks.updateAnalysis.mockImplementation((id, body) =>
    Promise.resolve({
      analysis: {
        id,
        name: body.name ?? 'Analysis',
        startFen: START_FEN,
        moves: [],
        collectionId: body.collectionId ?? null,
        createdAt: 1,
        updatedAt: 1
      }
    })
  );
  mocks.deleteAnalysis.mockResolvedValue({ ok: true });
  mocks.listCollections.mockResolvedValue({ collections: [] });
});

/** The latest stream request asked for this position with `multipv` lines. */
function expectLastRequest(fen: string, multipv = 3): void {
  expect(mocks.analyzePosition).toHaveBeenLastCalledWith(
    { fen, multipv },
    expect.any(Function),
    expect.any(AbortSignal)
  );
}

describe('the analysis board', { tags: ['component'] }, () => {
  it('shows the engine lines and evaluation for the starting position', async () => {
    render(<AnalysisPage />);

    expect(await screen.findByText(/d4 is best/u)).toBeTruthy();
    expect(screen.getByText('depth 16 · Stockfish')).toBeTruthy();
    // The best score appears in the summary and its line; the next lines have their own.
    expect(screen.getAllByText('+0.31')).toHaveLength(2);
    expect(screen.getByText('+0.20')).toBeTruthy();
    expect(screen.getByText('+0.15')).toBeTruthy();
    // White-favoured scores read as light pills, like the reference board.
    expect(
      screen.getAllByText('+0.31').every((pill) => pill.className.includes('bg-slate-100'))
    ).toBe(true);
    // Three lines by default: the fourth and fifth are not requested yet.
    expect(screen.queryByText('+0.10')).toBeNull();
    expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(3);
    const lines = screen.getByTestId('engine-lines');
    expect(lines.textContent).toContain('d4 is best');
    expect(lines.textContent).toContain('1... d5 2. c4');
    expect(lines.textContent).toContain('1. d4 d5 2. c4');
    expect(lines.textContent).toContain('1. e4 e5');
    expect(screen.getByTestId('board-quality').textContent).toBe('none');
  });

  it('lets the engine line count be chosen between 1 and 5, defaulting to 3', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    const select = screen.getByRole('combobox', { name: 'Lines' });
    expect(select).toHaveProperty('value', '3');
    expect(
      [...select.querySelectorAll('option')].map((option) => option.getAttribute('value'))
    ).toEqual(['1', '2', '3', '4', '5']);
    expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(3);

    fireEvent.change(select, { target: { value: '5' } });

    await waitFor(() => {
      expectLastRequest(START_FEN, 5);
    });
    await waitFor(() => {
      expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(5);
    });
    expect(window.localStorage.getItem('chess-mcp:analysis-lines')).toBe('5');
  });

  it('restores a saved engine line count', async () => {
    window.localStorage.setItem('chess-mcp:analysis-lines', '1');
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);

    expectLastRequest(START_FEN, 1);
    expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(1);
  });

  it('opens the opening explorer from the summary search button', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);

    fireEvent.click(screen.getByRole('button', { name: 'Explore this position' }));

    expect(screen.getByRole('button', { name: 'Explore' }).getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(screen.getByText('Loading the opening book…')).toBeTruthy();
  });

  it('deepens the displayed search as snapshots arrive', () => {
    let push: ((analysis: PositionAnalysis) => void) | null = null;
    mocks.analyzePosition.mockImplementation((_body, onUpdate) => {
      push = onUpdate;
      // Never settles: the test plays the stream's snapshots itself.
      return new Promise<void>(() => {});
    });
    render(<AnalysisPage />);
    expect(screen.getByText('Analysing…')).toBeTruthy();

    act(() => {
      push?.(
        positionAnalysis({
          depth: 4,
          lines: [analysisLine({ cp: 5, pv: ['d2d4'] })]
        })
      );
    });
    expect(screen.getByText('depth 4 · Stockfish')).toBeTruthy();
    expect(screen.getByText(/d4 is best/u)).toBeTruthy();

    act(() => {
      push?.(analysisFor(START_FEN));
    });
    expect(screen.getByText('depth 16 · Stockfish')).toBeTruthy();
    expect(screen.getByText('+0.20')).toBeTruthy();
  });

  it('plays a move, labels it, and analyses the new position', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);

    fireEvent.click(screen.getByTestId('board'));

    expect(await screen.findByRole('button', { name: 'e4' })).toBeTruthy();
    await waitFor(() => {
      expectLastRequest(AFTER_E4);
    });
    // The engine preferred d4 (+0.31) and e4 keeps most of the advantage (+0.20).
    const sentence = await screen.findByText(/e4 is excellent/u);
    expect(sentence.className).toContain('text-ink');
    expect(screen.getByTestId('board-quality').textContent).toBe('excellent');
    expect(screen.getByTestId('engine-lines').textContent).toContain('1... e5 2. Nf3');
  });

  it('steps back through the line and keeps the move’s verdict', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    fireEvent.click(screen.getByTestId('board'));
    await screen.findByText(/e4 is excellent/u);

    fireEvent.click(screen.getByRole('button', { name: 'Start of game' }));
    await waitFor(() => {
      expectLastRequest(START_FEN);
    });
    expect(screen.getByRole('button', { name: 'e4' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('board-quality').textContent).toBe('none');

    fireEvent.click(screen.getByRole('button', { name: 'e4' }));
    await waitFor(() => {
      expectLastRequest(AFTER_E4);
    });
    expect(screen.getByRole('button', { name: 'e4' }).getAttribute('aria-pressed')).toBe('true');
    expect(await screen.findByText(/e4 is excellent/u)).toBeTruthy();
    expect(screen.getByTestId('board-quality').textContent).toBe('excellent');
  });

  it('expands an engine line to show its full variation', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    const line = screen.getAllByRole('button', { expanded: false })[0];
    if (line === undefined) throw new Error('Expected an engine line button');
    expect(line.textContent).toContain('+0.31');

    fireEvent.click(line);

    expect(line.getAttribute('aria-expanded')).toBe('true');
  });

  it('previews the position after a hovered move in the move list', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    fireEvent.click(screen.getByTestId('board'));
    const cell = await screen.findByRole('button', { name: 'e4' });

    fireEvent.mouseEnter(cell, { clientX: 120, clientY: 120 });
    const preview = screen.getByTestId('move-preview');
    expect(preview.querySelector('[data-square="e4"]')?.getAttribute('style')).toContain(
      '255, 213, 79'
    );
    expect(preview.querySelector('[data-square="e2"]')?.getAttribute('style')).toContain(
      '255, 213, 79'
    );

    fireEvent.mouseLeave(cell);
    expect(screen.queryByTestId('move-preview')).toBeNull();
  });

  it('previews the position after a hovered move in an engine line', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    const tokens = within(screen.getByTestId('engine-lines')).getAllByTestId('san-move');
    // The summary's continuation opens with 1... d5, reaching the position after d5.
    const token = tokens[0];
    if (token === undefined) throw new Error('Expected a previewable engine move');

    fireEvent.mouseEnter(token, { clientX: 200, clientY: 200 });
    const preview = screen.getByTestId('move-preview');
    expect(preview.querySelector('[data-square="d5"]')?.getAttribute('style')).toContain(
      '255, 213, 79'
    );

    fireEvent.mouseLeave(token);
    expect(screen.queryByTestId('move-preview')).toBeNull();
  });

  it('loads a saved game from the Games tab and links to its review', async () => {
    mocks.state.games = {
      g1: publicGame({
        id: 'g1',
        moves: [record('e4', 'e2', 'e4', 'white'), record('e5', 'e7', 'e5', 'black')],
        status: { phase: 'checkmate', winner: 'white', reason: 'Checkmate' }
      })
    };
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);

    fireEvent.click(screen.getByRole('button', { name: /Games/u }));
    fireEvent.click(screen.getByRole('button', { name: /Alice vs Bob/u }));

    expect(await screen.findByRole('button', { name: 'e4' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'e5' })).toBeTruthy();
    await waitFor(() => {
      expectLastRequest(AFTER_E4_E5);
    });
    expect(
      screen.getAllByText('-0.35').every((pill) => pill.className.includes('bg-panel-2'))
    ).toBe(true);
    expect(screen.getByRole('link', { name: /Review/u }).getAttribute('href')).toBe('/game/g1');
  });

  it('plays a book move from the Explore tab and labels it a book move', async () => {
    const book = new Map<string, { eco: string; name: string } | null>();
    const startKey = normalizeFen(START_FEN);
    const afterE4Key = normalizeFen(AFTER_E4);
    if (startKey) book.set(startKey, { eco: 'A00', name: 'Start position' });
    if (afterE4Key) book.set(afterE4Key, { eco: 'B00', name: "King's Pawn Game" });
    mocks.book = book;
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);

    fireEvent.click(screen.getByRole('button', { name: 'Explore' }));
    expect(screen.getByText('Book moves')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /King's Pawn Game/u }));

    await waitFor(() => {
      expectLastRequest(AFTER_E4);
    });
    expect(await screen.findByText(/King's Pawn Game/u)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Analysis/u }));
    expect(await screen.findByRole('button', { name: 'e4' })).toBeTruthy();
    expect(await screen.findByText(/e4 is a book move/u)).toBeTruthy();
    expect(screen.getByTestId('board-quality').textContent).toBe('book');
  });

  it('labels the suggested best move as a book move when theory expects it', async () => {
    const book = new Map<string, { eco: string; name: string } | null>();
    const afterD4Key = normalizeFen('rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1');
    if (afterD4Key) book.set(afterD4Key, { eco: 'A40', name: "Queen's Pawn Game" });
    mocks.book = book;
    render(<AnalysisPage />);

    expect(await screen.findByText(/d4 is a book move/u)).toBeTruthy();
    expect(screen.queryByText(/d4 is best/u)).toBeNull();
    expect(within(screen.getByTestId('engine-lines')).getByAltText('Book')).toBeTruthy();
  });

  it('relabels a played move as a book move once the opening book loads', async () => {
    const { rerender } = render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    fireEvent.click(screen.getByTestId('board'));
    expect(await screen.findByText(/e4 is excellent/u)).toBeTruthy();

    const book = new Map<string, { eco: string; name: string } | null>();
    const afterE4Key = normalizeFen(AFTER_E4);
    if (afterE4Key) book.set(afterE4Key, { eco: 'B00', name: "King's Pawn Game" });
    mocks.book = book;
    rerender(<AnalysisPage />);

    expect(await screen.findByText(/e4 is a book move/u)).toBeTruthy();
    expect(screen.queryByText(/e4 is excellent/u)).toBeNull();
    expect(screen.getByTestId('board-quality').textContent).toBe('book');
  });

  it('shows download progress while Stockfish installs and skips the search', async () => {
    mocks.state.engine = availableEngine({
      phase: 'installing',
      version: 'Stockfish 19',
      download: { receivedBytes: 42, totalBytes: 100, percent: 42 }
    });
    render(<AnalysisPage />);

    expect(await screen.findByText(/Downloading Stockfish 19 — 42%/u)).toBeTruthy();
    expect(mocks.analyzePosition).not.toHaveBeenCalled();
  });

  it('offers a retry when Stockfish is unavailable', async () => {
    mocks.state.engine = availableEngine({
      phase: 'unavailable',
      error: 'Stockfish was not found.'
    });
    render(<AnalysisPage />);

    expect(await screen.findByText('Stockfish was not found.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry Stockfish setup' }));

    await waitFor(() => {
      expect(mocks.installEngine).toHaveBeenCalledTimes(1);
    });
    expect(mocks.mergeEngine).toHaveBeenCalledWith(availableEngine({ version: 'Stockfish 19' }));
  });

  it('describes a finished position instead of showing lines', async () => {
    mocks.analyzePosition.mockImplementation((_body, onUpdate) => {
      onUpdate(positionAnalysis({ finished: 'checkmate', lines: [], depth: 0 }));
      return Promise.resolve();
    });
    render(<AnalysisPage />);

    expect(await screen.findByText(/Checkmate — the position is decided/u)).toBeTruthy();
    expect(screen.queryByTestId('engine-lines')).toBeNull();
  });

  it('analyses a custom starting FEN entered in the panel', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';

    fireEvent.change(screen.getByLabelText('Starting FEN'), { target: { value: fen } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));

    await waitFor(() => {
      expect(mocks.analyzePosition).toHaveBeenLastCalledWith(
        { fen, multipv: 3 },
        expect.any(Function),
        expect.any(AbortSignal)
      );
    });
    expect(screen.getByText(/Starting position · Custom FEN/u)).toBeTruthy();
  });

  it('explains a malformed starting FEN instead of applying it', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);

    fireEvent.change(screen.getByLabelText('Starting FEN'), { target: { value: 'nope' } });

    expect(screen.getByText(/not a valid FEN/u)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set' })).toHaveProperty('disabled', true);
  });

  it('saves the current line to the library', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    fireEvent.click(screen.getByTestId('board'));
    await screen.findByText(/e4 is excellent/u);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const nameInput = screen.getByRole('textbox', { name: 'Analysis name' });
    expect(nameInput).toHaveProperty('value', `Analysis ${new Date().toISOString().slice(0, 10)}`);
    fireEvent.change(nameInput, { target: { value: 'My line' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save line' }));

    await waitFor(() => {
      expect(mocks.createAnalysis).toHaveBeenCalledWith({
        name: 'My line',
        startFen: START_FEN,
        moves: [{ uci: 'e2e4' }]
      });
    });
    expect(await screen.findByText('Saved "My line".')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Analysis name' })).toBeNull();
  });

  it('saves the current line into a chosen collection', async () => {
    mocks.listCollections.mockResolvedValue({
      collections: [
        {
          id: 'col00001',
          name: 'Openings',
          analysisCount: 3,
          createdAt: 1,
          updatedAt: 1
        }
      ]
    });
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    fireEvent.click(screen.getByTestId('board'));
    await screen.findByText(/e4 is excellent/u);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const collectionSelect = await screen.findByRole('combobox', { name: 'Collection' });
    fireEvent.change(collectionSelect, { target: { value: 'col00001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save line' }));

    await waitFor(() => {
      expect(mocks.createAnalysis).toHaveBeenCalledWith(
        expect.objectContaining({
          collectionId: 'col00001',
          startFen: START_FEN,
          moves: [{ uci: 'e2e4' }]
        })
      );
    });
  });

  it('shows a save error from the server', async () => {
    mocks.createAnalysis.mockRejectedValueOnce(
      new Error('An analysis can hold at most 500 moves.')
    );
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save line' }));

    expect(await screen.findByText('An analysis can hold at most 500 moves.')).toBeTruthy();
  });

  it('downloads the current line as PGN and JSON', async () => {
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);
    fireEvent.click(screen.getByTestId('board'));
    await screen.findByText(/e4 is excellent/u);

    fireEvent.click(screen.getByRole('button', { name: 'Download PGN' }));
    expect(mocks.downloadText).toHaveBeenCalledWith(
      'analysis.pgn',
      expect.stringContaining('1. e4 *'),
      'application/x-chess-pgn'
    );
    const pgn = mocks.downloadText.mock.calls[0]?.[1] ?? '';
    expect(pgn).toContain('[Event "Analysis"]');
    expect(pgn).not.toContain('[SetUp');

    fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }));
    expect(mocks.downloadText).toHaveBeenLastCalledWith(
      'analysis.json',
      expect.any(String),
      'application/json'
    );
    const json = JSON.parse(mocks.downloadText.mock.calls[1]?.[1] ?? '{}') as {
      startFen: string;
      moves: readonly { readonly uci: string; readonly san: string }[];
    };
    expect(json).toEqual({
      startFen: START_FEN,
      moves: [{ uci: 'e2e4', san: 'e4' }]
    });
  });

  it('loads a saved analysis from the Library tab', async () => {
    const saved: SavedAnalysis = {
      id: 'abc12345',
      name: 'Opening prep',
      startFen: START_FEN,
      moves: [
        { uci: 'e2e4', san: 'e4' },
        { uci: 'e7e5', san: 'e5' }
      ],
      collectionId: null,
      createdAt: 1,
      updatedAt: 1
    };
    mocks.listAnalyses.mockResolvedValue({ analyses: [saved] });
    render(<AnalysisPage />);
    await screen.findByText(/d4 is best/u);

    fireEvent.click(screen.getByRole('button', { name: /Library/u }));
    fireEvent.click(await screen.findByRole('button', { name: 'Load Opening prep' }));

    expect(await screen.findByRole('button', { name: 'e4' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'e5' })).toBeTruthy();
    await waitFor(() => {
      expectLastRequest(AFTER_E4_E5);
    });
    expect(screen.getByRole('button', { name: /^Analysis/u }).getAttribute('aria-pressed')).toBe(
      'true'
    );
  });
});
