import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';

import type { PositionAnalysis } from '../../../src/shared/analysis';
import {
  analysisFileName,
  analysisLineJson,
  analysisPgn as analysisDocumentPgn,
  type AnalysisCollection,
  type AnalysisLine,
  type SavedAnalysis
} from '../../../src/shared/analysisLibrary';
import {
  bookContinuations,
  bookForMoves,
  deepestOpening,
  isStandardStart
} from '../../../src/shared/openings';
import type { EngineStatus, MoveInput, PublicGame } from '../../../src/shared/protocol';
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
  replayUciMoves,
  savedAnalysisMoves,
  type AnalysisMove,
  type BoardPreview,
  type PreviewHandlers,
  type PreviewPoint
} from '../lib/analysis';
import { api } from '../lib/api';
import { downloadText } from '../lib/download';
import { errorMessage } from '../lib/errors';
import { reviewMode } from '../lib/boardMode';
import {
  classificationSentence,
  classifyPlayedMove,
  withBookVerdict,
  type MoveClassification
} from '../lib/classification';
import { mergeEngine, useLive } from '../lib/live';
import { loadOpeningsBook, useOpeningBook } from '../lib/openings';
import { Link } from '../lib/router';
import { useAsyncAction } from '../lib/useAsyncAction';
import { useBoardOrientation } from '../lib/useBoardOrientation';
import { useCopyToClipboard } from '../lib/useCopyToClipboard';
import { usePositionAnalysis } from '../lib/usePositionAnalysis';
import { AnalysisBoardColumn } from './analysis/AnalysisBoardColumn';
import { AnalysisMoves } from './analysis/AnalysisMoves';
import { AnalysisPanelHeader, type AnalysisTabId } from './analysis/AnalysisPanelHeader';
import { EngineLines } from './analysis/EngineLines';
import { ExploreTab } from './analysis/ExploreTab';
import { GamesTab } from './analysis/GamesTab';
import { LibraryTab } from './analysis/LibraryTab';
import { MovePreviewCard } from './analysis/MovePreviewCard';
import { StartPositionForm } from './analysis/StartPositionForm';
import { CopyButton } from './CopyButton';
import { AnalysisIcon, CheckIcon, PlusIcon } from './Icons';
import { MoveControls } from './MoveControls';
import { OpeningLabel } from './OpeningLabel';
import { TablebasePanel } from './analysis/TablebasePanel';

const COPY_KEY = 'analysis-pgn';
/** The new position has to settle to this depth before the move is labelled. */
const CLASSIFY_MIN_DEPTH = 12;
const LINES_KEY = 'chess-mcp:analysis-lines';
const LINE_COUNTS = [1, 2, 3, 4, 5] as const;
const DEFAULT_LINES = 3;

/** The saved engine-line count, falling back to three for anything unusable. */
function initialLines(): number {
  try {
    const stored = Number(window.localStorage.getItem(LINES_KEY));
    if (Number.isInteger(stored) && stored >= 1 && stored <= 5) return stored;
  } catch {
    // Storage may be blocked; the default still works for this tab.
  }
  return DEFAULT_LINES;
}

/** A just-played move waiting for the new position's search to deepen enough. */
interface PendingReview {
  readonly ply: number;
  readonly move: AnalysisMove;
  readonly beforeFen: string;
  readonly afterFen: string;
  readonly before: PositionAnalysis | null;
}

interface PreviewState {
  readonly id: string;
  readonly board: BoardPreview;
  readonly point: PreviewPoint;
}

interface EngineReportProps {
  readonly engine: EngineStatus | null;
  readonly analysis: PositionAnalysis | null;
  readonly pending: boolean;
  readonly error: string | null;
  /** Plies played before the position, to number the engine's lines. */
  readonly startPly: number;
  /** Verdict for the move that reached this position, when one is known. */
  readonly classification: MoveClassification | null;
  /** True when the engine's suggested best move follows opening theory. */
  readonly bestBookMove: boolean;
  readonly preview: PreviewHandlers;
  readonly onExplore: () => void;
  readonly installBusy: boolean;
  readonly installError: string | null;
  readonly onInstall: () => void;
}

/** The engine's lines when it has answered, otherwise its setup state. */
function EngineReport({
  engine,
  analysis,
  pending,
  error,
  startPly,
  classification,
  bestBookMove,
  preview,
  onExplore,
  installBusy,
  installError,
  onInstall
}: Readonly<EngineReportProps>) {
  if (analysis !== null) {
    if (analysis.finished === null) {
      return (
        <EngineLines
          analysis={analysis}
          startPly={startPly}
          classification={classification}
          bestBookMove={bestBookMove}
          preview={preview}
          onExplore={onExplore}
        />
      );
    }
    return (
      <p className="px-3 py-2 text-xs text-muted">
        {classification !== null && (
          <span className="font-semibold text-accent-strong">
            {classificationSentence(classification.san, classification.quality)}.{' '}
          </span>
        )}
        {analysis.finished === 'checkmate'
          ? 'Checkmate — the position is decided.'
          : analysis.finished === 'stalemate'
            ? 'Stalemate — the game is drawn.'
            : 'Draw — the position is decided.'}
      </p>
    );
  }

  if (engine?.phase === 'installing') {
    const percent = engine.download?.percent ?? null;
    return (
      <output className="block px-3 py-2 text-xs text-muted">
        Downloading {engine.version ?? 'Stockfish'}
        {percent === null ? '…' : ` — ${Math.round(percent)}%`}. Analysis starts when it is ready.
      </output>
    );
  }

  if (engine?.phase === 'unavailable' || engine?.phase === 'failed') {
    return (
      <div className="space-y-2 px-3 py-2 text-xs text-muted">
        <p>{engine.error ?? 'Stockfish is not available.'}</p>
        <button
          type="button"
          className="btn btn-secondary py-1.5 text-xs"
          disabled={installBusy}
          onClick={onInstall}
          title="Retry Stockfish setup"
        >
          Retry Stockfish setup
        </button>
        {installError && <p className="text-danger">{installError}</p>}
      </div>
    );
  }

  if (error !== null) return <p className="px-3 py-2 text-xs text-danger">{error}</p>;
  if (pending) return <p className="px-3 py-2 text-xs text-muted">Analysing…</p>;
  if (engine === null) {
    return <p className="px-3 py-2 text-xs text-muted">Checking the analysis engine…</p>;
  }
  return null;
}

/**
 * The analysis board: play either side freely, watch Stockfish MultiPV lines
 * update for the position on the board, and load a saved game or the local
 * opening book to explore from it.
 */
export function AnalysisPage() {
  const { engine, games } = useLive();
  const book = useOpeningBook();
  const [startFen, setStartFen] = useState(ANALYSIS_START_FEN);
  const [history, setHistory] = useState<readonly AnalysisMove[]>([]);
  const [ply, setPly] = useState(0);
  /** Saved game loaded onto the board, so its page can be opened for review. */
  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [tab, setTab] = useState<AnalysisTabId>('analysis');
  const [classifications, setClassifications] = useState<
    Readonly<Record<number, MoveClassification>>
  >({});
  const [pendingReview, setPendingReview] = useState<PendingReview | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [lines, setLines] = useState(initialLines);
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveCollections, setSaveCollections] = useState<readonly AnalysisCollection[]>([]);
  const [saveCollectionId, setSaveCollectionId] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { orientation, flip } = useBoardOrientation('white');
  const { copiedKey, copy } = useCopyToClipboard();
  const { busy: installBusy, error: installError, run } = useAsyncAction();

  const fen = positionFen(startFen, history, ply);
  const turn = fenTurn(fen);
  const engineReady = engine?.phase === 'available';
  const { analysis, pending, error } = usePositionAnalysis(fen, engineReady, lines);

  useEffect(() => {
    if (!book) void loadOpeningsBook();
  }, [book]);

  const changeLines = useCallback((next: number): void => {
    setLines(next);
    try {
      window.localStorage.setItem(LINES_KEY, String(next));
    } catch {
      // The in-memory choice still applies for this tab.
    }
  }, []);
  const openExplore = useCallback((): void => {
    setTab('explore');
  }, []);

  const showPreview = useCallback((id: string, board: BoardPreview, point: PreviewPoint): void => {
    setPreview({ id, board, point });
  }, []);
  const hidePreview = useCallback((id: string): void => {
    setPreview((current) => (current?.id === id ? null : current));
  }, []);
  const previewHandlers = useMemo<PreviewHandlers>(
    () => ({ show: showPreview, hide: hidePreview }),
    [showPreview, hidePreview]
  );

  const bookPlies = useMemo(
    () => (book ? bookForMoves(startFen, history, book) : []),
    [book, history, startFen]
  );
  const opening = useMemo(() => deepestOpening(bookPlies.slice(0, ply)), [bookPlies, ply]);

  const selectPly = useCallback(
    (next: number | null): void => {
      setPly(next === null ? history.length : Math.max(0, Math.min(history.length, next)));
    },
    [history.length]
  );

  /** Play a move from the position on the board; a new move replaces the old tail. */
  const play = useCallback(
    (move: Readonly<MoveInput>): boolean => {
      const next = playMove(fen, move);
      if (!next) return false;
      const targetPly = ply + 1;
      setHistory((current) => [...current.slice(0, ply), next]);
      setPly(targetPly);
      // Verdicts past the branch point described moves that no longer exist.
      setClassifications((current) => {
        const kept: Record<number, MoveClassification> = {};
        for (const [key, value] of Object.entries(current)) {
          if (Number(key) < targetPly) kept[Number(key)] = value;
        }
        return kept;
      });
      setPendingReview({
        ply: targetPly,
        move: next,
        beforeFen: fen,
        afterFen: next.fen,
        before: analysis
      });
      setPreview(null);
      return true;
    },
    [analysis, fen, ply]
  );

  const handleMove = useCallback(
    (move: Readonly<MoveInput>): void => {
      play(move);
    },
    [play]
  );

  const playUci = useCallback(
    (uci: string): void => {
      const move = parseUciMove(uci);
      if (move !== null) play(move);
    },
    [play]
  );

  const analyzeGame = useCallback((game: Readonly<PublicGame>): void => {
    const moves = replayMoves(game.initialFen, game.moves);
    setStartFen(game.initialFen);
    setHistory(moves);
    setPly(moves.length);
    setActiveGameId(game.id);
    setClassifications({});
    setPendingReview(null);
    setPreview(null);
    setTab('analysis');
  }, []);

  const resetBoard = useCallback((): void => {
    setStartFen(ANALYSIS_START_FEN);
    setHistory([]);
    setPly(0);
    setActiveGameId(null);
    setClassifications({});
    setPendingReview(null);
    setPreview(null);
  }, []);

  const applyStartFen = useCallback((nextFen: string): void => {
    setStartFen(nextFen);
    setHistory([]);
    setPly(0);
    setActiveGameId(null);
    setClassifications({});
    setPendingReview(null);
    setPreview(null);
    setTab('analysis');
  }, []);

  const copyPgn = useCallback((): void => {
    void copy(analysisPgn(startFen, history), COPY_KEY);
  }, [copy, history, startFen]);

  const line = useMemo<AnalysisLine>(
    () => ({ startFen, moves: savedAnalysisMoves(history) }),
    [history, startFen]
  );

  const downloadPgn = useCallback((): void => {
    downloadText(
      analysisFileName('analysis', 'pgn'),
      analysisDocumentPgn(line),
      'application/x-chess-pgn'
    );
  }, [line]);

  const downloadJson = useCallback((): void => {
    downloadText(analysisFileName('analysis', 'json'), analysisLineJson(line), 'application/json');
  }, [line]);

  const openSave = useCallback((): void => {
    setSaveOpen(true);
    setSaveName(`Analysis ${new Date().toISOString().slice(0, 10)}`);
    setSaveCollectionId('');
    setSaveError(null);
    setSaveMessage(null);
    void (async () => {
      try {
        const { collections } = await api.listCollections();
        setSaveCollections(collections);
      } catch {
        setSaveCollections([]);
      }
    })();
  }, []);

  const submitSave = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (saveBusy) return;
    setSaveBusy(true);
    setSaveError(null);
    try {
      const trimmed = saveName.trim();
      const { analysis: saved } = await api.createAnalysis({
        ...(trimmed.length > 0 ? { name: trimmed } : {}),
        ...(saveCollectionId.length > 0 ? { collectionId: saveCollectionId } : {}),
        startFen,
        moves: line.moves.map((move) => ({ uci: move.uci }))
      });
      setSaveOpen(false);
      setSaveMessage(`Saved "${saved.name}".`);
      setLibraryRefresh((current) => current + 1);
    } catch (failure) {
      setSaveError(errorMessage(failure));
    } finally {
      setSaveBusy(false);
    }
  };

  const loadAnalysis = useCallback((saved: Readonly<SavedAnalysis>): void => {
    const moves = replayUciMoves(saved.startFen, saved.moves);
    setStartFen(saved.startFen);
    setHistory(moves);
    setPly(moves.length);
    setActiveGameId(null);
    setClassifications({});
    setPendingReview(null);
    setPreview(null);
    setTab('analysis');
  }, []);

  const installEngine = useCallback((): void => {
    void run(async () => {
      const { engine: next } = await api.installEngine();
      mergeEngine(next);
    });
  }, [run]);

  // Label a played move once the new position's search is deep enough: the
  // classification compares the streamed verdict before the move with this one.
  useEffect(() => {
    if (pendingReview === null) return;
    const after = analysis?.fen === pendingReview.afterFen ? analysis : null;
    if (after === null) return;
    if (after.finished === null && after.depth < CLASSIFY_MIN_DEPTH) return;
    const classified = classifyPlayedMove({
      move: pendingReview.move,
      beforeFen: pendingReview.beforeFen,
      afterFen: pendingReview.afterFen,
      before: pendingReview.before,
      after
    });
    if (classified !== null) {
      const target = pendingReview.ply;
      // oxlint-disable-next-line react/set-state-in-effect -- the label is derived from the streamed snapshot
      setClassifications((current) => ({ ...current, [target]: classified }));
    }
    setPendingReview(null);
  }, [analysis, pendingReview]);

  // The book can load after a move was classified, so the theory label is
  // applied here from the current book rather than frozen into the verdict.
  const inBook =
    book !== null && (ply === 0 ? isStandardStart(startFen) : bookPlies[ply - 1]?.book === true);
  const classification = withBookVerdict(ply > 0 ? (classifications[ply] ?? null) : null, inBook);
  const bestMoveUci = analysis?.lines[0]?.pv[0] ?? null;
  const bestBookMove = useMemo(() => {
    if (book === null || !inBook || bestMoveUci === null) return false;
    return bookContinuations(fen, book).some((entry) => entry.uci === bestMoveUci);
  }, [bestMoveUci, book, fen, inBook]);
  const evalCp = analysis ? positionEvalCp(analysis) : null;
  const bestMove = engineArrow(analysis);
  const lastMove = ply > 0 ? (history[ply - 1] ?? null) : null;
  const savedGames = useMemo(() => Object.values(games), [games]);
  const engineSummary = analysis
    ? `depth ${analysis.depth} · ${analysis.engineName}`
    : (engine?.name ?? engine?.version ?? 'Stockfish');

  return (
    <div className="mx-auto flex h-full w-full max-w-480 flex-col px-3 pb-3 pt-2 sm:px-6">
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-3 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-1 xl:grid-cols-[minmax(0,1fr)_440px]">
        <AnalysisBoardColumn
          fen={fen}
          orientation={orientation}
          turn={turn}
          lastMove={lastMove}
          evalCp={evalCp}
          bestMove={bestMove}
          moveQuality={classification?.quality ?? null}
          onMove={handleMove}
        />

        <aside className="panel flex max-h-[52dvh] min-h-0 flex-col overflow-hidden lg:max-h-none">
          <AnalysisPanelHeader tab={tab} onSelectTab={setTab} onFlip={flip} />

          {tab === 'analysis' ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-[11px]">
                <CheckIcon className="h-3.5 w-3.5 shrink-0 text-accent-strong" />
                <span className="shrink-0 font-semibold text-ink">Analysis</span>
                <span className="ml-auto truncate font-mono text-muted">{engineSummary}</span>
                <label
                  className="flex shrink-0 items-center gap-1 border-l border-line pl-2 text-muted"
                  title="Engine lines shown"
                >
                  Lines
                  <select
                    className="rounded-md border border-line bg-panel-2 px-1 py-0.5 font-mono text-[11px] font-semibold text-ink"
                    value={lines}
                    onChange={(event) => {
                      changeLines(Number(event.target.value));
                    }}
                  >
                    {LINE_COUNTS.map((count) => (
                      <option key={count} value={count}>
                        {count}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="scroll-thin max-h-64 shrink-0 overflow-y-auto">
                <EngineReport
                  engine={engine}
                  analysis={analysis}
                  pending={pending}
                  error={error}
                  startPly={ply}
                  classification={classification}
                  bestBookMove={bestBookMove}
                  preview={previewHandlers}
                  onExplore={openExplore}
                  installBusy={installBusy}
                  installError={installError}
                  onInstall={installEngine}
                />
              </div>

              {opening && (
                <div className="flex shrink-0 items-center gap-2 border-y border-line px-3 py-1.5">
                  <p className="min-w-0 flex-1 truncate text-[11px] leading-4 text-muted">
                    <OpeningLabel opening={opening} fen={fen} />
                  </p>
                </div>
              )}

              <TablebasePanel fen={fen} onPlayUci={playUci} />

              <AnalysisMoves
                moves={history}
                selectedPly={ply}
                onSelectPly={selectPly}
                preview={previewHandlers}
              />

              <StartPositionForm
                key={startFen}
                startFen={startFen}
                onApply={applyStartFen}
                onReset={resetBoard}
              />

              <div className="shrink-0 space-y-2 border-t border-line px-3 py-2">
                <MoveControls
                  total={history.length}
                  mode={reviewMode(ply)}
                  onSelectPly={selectPly}
                />
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost flex-1 py-1.5 text-xs"
                    onClick={resetBoard}
                    title="Start a new analysis"
                  >
                    <PlusIcon className="h-3.5 w-3.5" />
                    New
                  </button>
                  <CopyButton
                    copied={copiedKey === COPY_KEY}
                    onClick={copyPgn}
                    disabled={history.length === 0}
                    className="btn btn-ghost flex-1 py-1.5 text-xs"
                    iconClassName="h-3.5 w-3.5"
                    copiedLabel="Copied"
                  >
                    Copy PGN
                  </CopyButton>
                  <button
                    type="button"
                    className="btn btn-ghost flex-1 py-1.5 text-xs"
                    onClick={openSave}
                    title="Save this line to the library"
                  >
                    Save
                  </button>
                  {activeGameId !== null && (
                    <Link
                      to={`/game/${activeGameId}`}
                      className="btn btn-ghost flex-1 py-1.5 text-xs"
                      title="Open this game's page to review it"
                    >
                      <AnalysisIcon className="h-3.5 w-3.5" />
                      Review
                    </Link>
                  )}
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost flex-1 py-1.5 text-xs"
                    onClick={downloadPgn}
                    title="Download this line as PGN"
                  >
                    Download PGN
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost flex-1 py-1.5 text-xs"
                    onClick={downloadJson}
                    title="Download this line as JSON"
                  >
                    Download JSON
                  </button>
                </div>
                {saveOpen && (
                  <form
                    className="flex gap-1"
                    onSubmit={(event) => {
                      void submitSave(event);
                    }}
                  >
                    <input
                      className="input min-w-0 flex-1 py-1 text-xs"
                      aria-label="Analysis name"
                      value={saveName}
                      maxLength={80}
                      onChange={(event) => {
                        setSaveName(event.target.value);
                      }}
                    />
                    {saveCollections.length > 0 && (
                      <select
                        className="input py-1 text-xs"
                        aria-label="Collection"
                        value={saveCollectionId}
                        onChange={(event) => {
                          setSaveCollectionId(event.target.value);
                        }}
                      >
                        <option value="">Uncollected</option>
                        {saveCollections.map((collection) => (
                          <option key={collection.id} value={collection.id}>
                            {collection.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="submit"
                      className="btn btn-primary px-2 py-1 text-[10px]"
                      disabled={saveBusy}
                    >
                      {saveBusy ? 'Saving…' : 'Save line'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost px-2 py-1 text-[10px]"
                      onClick={() => {
                        setSaveOpen(false);
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                )}
                {saveError !== null && <p className="text-[11px] text-danger">{saveError}</p>}
                {saveMessage !== null && (
                  <p className="text-[11px] text-accent-strong">{saveMessage}</p>
                )}
              </div>
            </div>
          ) : tab === 'games' ? (
            <GamesTab games={savedGames} activeId={activeGameId} onAnalyze={analyzeGame} />
          ) : tab === 'library' ? (
            <LibraryTab key={libraryRefresh} onLoad={loadAnalysis} />
          ) : (
            <ExploreTab
              fen={fen}
              turn={turn}
              book={book}
              opening={opening}
              onPlayUci={playUci}
              preview={previewHandlers}
            />
          )}
        </aside>
      </div>

      {preview !== null && (
        <MovePreviewCard board={preview.board} point={preview.point} orientation={orientation} />
      )}
    </div>
  );
}
