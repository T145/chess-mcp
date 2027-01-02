import { useCallback, useEffect, useState } from 'react';

import type { MoveInput, MoveRecord } from '../../../src/shared/protocol';
import type {
  ChessComPuzzleMeta,
  PuzzleHint,
  PuzzleHistoryEntry,
  PuzzleHistoryInput,
  PuzzleMove,
  PuzzleOutcome,
  PuzzleRating,
  PuzzleStats,
  PuzzleStatus,
  PuzzleView
} from '../../../src/shared/puzzles';
import { applyPuzzleOutcome, EMPTY_PUZZLE_STATS } from '../../../src/shared/puzzles';
import { isRecord } from '../../../src/shared/guards';
import { api } from '../lib/api';
import type { StoredAccount } from '../lib/account';
import { errorMessage } from '../lib/errors';
import { prependPuzzleHistory, readPuzzleHistory, writePuzzleHistory } from '../lib/puzzleHistory';
import { useFitSquare } from '../lib/useFitSquare';
import { Board } from './Board';
import { PuzzleHistoryPanel } from './PuzzleHistoryPanel';

type FeedbackKind = 'correct' | 'wrong' | 'solved' | null;

interface Feedback {
  readonly kind: FeedbackKind;
  readonly text: string;
}

/** Where a Chess.com puzzle came from, so its title and page stay visible. */
interface PuzzleOrigin {
  readonly kind: 'daily' | 'random';
  readonly meta: ChessComPuzzleMeta;
}

/** The rating/source chip: a rating, an unrated source label, or a placeholder. */
function puzzleBadge(puzzle: PuzzleView | null, origin: PuzzleOrigin | null): string {
  if (!puzzle) return 'Puzzles ready';
  if (puzzle.rating !== null) return `${puzzle.rating} rated`;
  if (origin === null) return 'Unrated puzzle';
  return origin.kind === 'daily' ? 'Daily puzzle' : 'Random puzzle';
}

const STATS_KEY = 'chess-mcp:puzzle-stats';

const RATINGS = [800, 1000, 1200, 1400, 1600, 1800, 2000, 2200] as const;

const THEMES = [
  { value: '', label: 'Any theme' },
  { value: 'mateIn1', label: 'Mate in 1' },
  { value: 'mateIn2', label: 'Mate in 2' },
  { value: 'mateIn3', label: 'Mate in 3' },
  { value: 'fork', label: 'Fork' },
  { value: 'pin', label: 'Pin' },
  { value: 'skewer', label: 'Skewer' },
  { value: 'discoveredAttack', label: 'Discovered attack' },
  { value: 'doubleCheck', label: 'Double check' },
  { value: 'sacrifice', label: 'Sacrifice' },
  { value: 'endgame', label: 'Endgame' },
  { value: 'opening', label: 'Opening' },
  { value: 'middlegame', label: 'Middlegame' }
] as const;

function readStats(): PuzzleStats {
  try {
    const raw = window.localStorage.getItem(STATS_KEY);
    if (!raw) return EMPTY_PUZZLE_STATS;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return EMPTY_PUZZLE_STATS;
    const solved = Number(value.solved);
    const attempted = Number(value.attempted);
    const streak = Number(value.streak);
    const bestStreak = Number(value.bestStreak);
    if (![solved, attempted, streak, bestStreak].every((entry) => Number.isInteger(entry))) {
      return EMPTY_PUZZLE_STATS;
    }
    return { solved, attempted, streak, bestStreak };
  } catch {
    return EMPTY_PUZZLE_STATS;
  }
}

/** True when the browser's counters show activity worth seeding into an account. */
function hasStats(stats: Readonly<PuzzleStats>): boolean {
  return stats.solved > 0 || stats.attempted > 0 || stats.streak > 0 || stats.bestStreak > 0;
}

function writeStats(stats: Readonly<PuzzleStats>): void {
  try {
    window.localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // The in-memory counters still work for this tab.
  }
}

function moveToUci(move: Readonly<MoveInput>): string {
  if (typeof move === 'string') return move;
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

function toMoveRecord(
  move: Readonly<PuzzleMove> | null,
  color: 'white' | 'black'
): MoveRecord | null {
  return move ? { san: '', from: move.from, to: move.to, color } : null;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function PuzzlesPage({ account }: Readonly<{ account: StoredAccount | null }>) {
  const accountId = account?.id ?? null;
  const [status, setStatus] = useState<PuzzleStatus | null>(null);
  const [puzzle, setPuzzle] = useState<PuzzleView | null>(null);
  const [fen, setFen] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [lastMove, setLastMove] = useState<PuzzleMove | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({ kind: null, text: '' });
  const [hint, setHint] = useState<PuzzleHint | null>(null);
  const [origin, setOrigin] = useState<PuzzleOrigin | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null until the player picks a band: signed-in accounts default to 'auto',
  // which asks the server to target their own puzzle rating.
  const [ratingChoice, setRatingChoice] = useState<string | null>(null);
  const [puzzleRating, setPuzzleRating] = useState<PuzzleRating | null>(null);
  const [lastDelta, setLastDelta] = useState<number | null>(null);
  const [theme, setTheme] = useState('');
  const [stats, setStats] = useState<PuzzleStats>(() => readStats());
  const [history, setHistory] = useState<PuzzleHistoryEntry[]>(() => readPuzzleHistory());
  const [hintCount, setHintCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  // A rated miss ends the attempt; the board stays locked until the next puzzle.
  const [attemptOver, setAttemptOver] = useState(false);
  // Signing out mid-session falls back to the manual filter without a state reset.
  const effectiveChoice =
    ratingChoice === null || (ratingChoice === 'auto' && accountId === null)
      ? accountId === null
        ? '1200'
        : 'auto'
      : ratingChoice;
  /** null while 'auto': the server resolves the band from the account rating. */
  const rating = effectiveChoice === 'auto' ? null : Number(effectiveChoice);

  const refreshStatus = useCallback(async (): Promise<void> => {
    try {
      const { puzzles } = await api.getPuzzles();
      setStatus(puzzles);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }, []);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the initial status is fetched from the server
    void refreshStatus();
  }, [refreshStatus]);

  const phase = status?.phase;
  useEffect(() => {
    if (phase !== 'downloading' && phase !== 'importing') return () => {};
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 2_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [phase, refreshStatus]);

  // Load (and keep) the signed-in account's puzzle rating chip.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the rating chip resets when the account changes
    setPuzzleRating(null);
    setLastDelta(null);
    if (accountId === null) return () => {};
    let active = true;
    void (async () => {
      try {
        const { rating: current } = await api.getPuzzleRating();
        if (active) setPuzzleRating(current);
      } catch {
        // The rating chip is best-effort; puzzle training works without it.
      }
    })();
    return () => {
      active = false;
    };
  }, [accountId]);

  // Signed-in counters live on the server and follow the account to any browser;
  // a signed-out browser keeps its own. An account with none stored yet adopts
  // this browser's counters, so a player who trained signed out keeps their tally.
  useEffect(() => {
    if (accountId === null) {
      // oxlint-disable-next-line react/set-state-in-effect -- signing out shows the browser's own counters
      setStats(readStats());
      return () => {};
    }
    let active = true;
    void (async () => {
      try {
        const { stats: remote } = await api.getPuzzleStats();
        if (!active) return;
        if (remote) {
          writeStats(remote);
          setStats(remote);
          return;
        }
        const local = readStats();
        if (!hasStats(local)) return;
        const { stats: seeded } = await api.adoptPuzzleStats(local);
        if (!active || !seeded) return;
        writeStats(seeded);
        setStats(seeded);
      } catch {
        // The browser's own counters keep working while the server is unavailable.
      }
    })();
    return () => {
      active = false;
    };
  }, [accountId]);

  // Signed-in history follows the account; signed-out history lives in the
  // browser, mirroring how the counters work.
  useEffect(() => {
    if (accountId === null) {
      // oxlint-disable-next-line react/set-state-in-effect -- signing out shows the browser's own history
      setHistory(readPuzzleHistory());
      return () => {};
    }
    let active = true;
    void (async () => {
      try {
        const { history: remote } = await api.getPuzzleHistory(10);
        if (active) setHistory([...remote]);
      } catch {
        // History is best-effort; training works without it.
      }
    })();
    return () => {
      active = false;
    };
  }, [accountId]);

  const loadNext = useCallback(async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setLastDelta(null);
    setAttemptOver(false);
    try {
      // Auto rating is resolved server-side from the signed-in account.
      const { puzzle: next } = await api.nextPuzzle({
        ...(rating === null ? {} : { rating }),
        ...(theme.length > 0 ? { theme } : {})
      });
      setPuzzle(next);
      setOrigin(null);
      setFen(next?.fen ?? null);
      setStep(0);
      setLastMove(next?.lastMove ?? null);
      setFeedback({ kind: null, text: '' });
      setHint(null);
      setHintCount(0);
      setLoaded(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }, [rating, theme]);

  const loadChessCom = async (kind: 'daily' | 'random'): Promise<void> => {
    setBusy(true);
    setError(null);
    setLastDelta(null);
    setAttemptOver(false);
    try {
      const response = kind === 'daily' ? await api.getDailyPuzzle() : await api.getRandomPuzzle();
      setPuzzle(response.puzzle);
      setOrigin({ kind, meta: response.meta });
      setFen(response.puzzle.fen);
      setStep(0);
      setLastMove(response.puzzle.lastMove);
      setFeedback({ kind: null, text: '' });
      setHint(null);
      setHintCount(0);
      setLoaded(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const refreshHistory = useCallback(async (): Promise<void> => {
    if (accountId === null) {
      setHistory(readPuzzleHistory());
      return;
    }
    try {
      const { history: remote } = await api.getPuzzleHistory(10);
      setHistory([...remote]);
    } catch {
      // History is best-effort; training works without it.
    }
  }, [accountId]);

  useEffect(() => {
    if (status?.phase !== 'ready' || puzzle || loaded || busy || error) return () => {};
    // oxlint-disable-next-line react/set-state-in-effect -- loading the next puzzle is a server fetch
    void loadNext();
    return () => {};
  }, [status?.phase, puzzle, loaded, busy, error, loadNext]);

  /** Server counters win when present; anonymous play folds the move locally. */
  const settleStats = (outcome: Readonly<PuzzleOutcome>, remote: PuzzleStats | null): void => {
    setStats((current) => {
      const next = remote ?? applyPuzzleOutcome(current, outcome);
      writeStats(next);
      return next;
    });
  };

  /**
   * A settled attempt goes into the account's server history when signed in
   * (the server already wrote it), or into this browser's history when not.
   * Intermediate correct moves never call this.
   */
  const recordAttempt = (solved: boolean, hinted: boolean, ratingDelta: number | null): void => {
    if (!puzzle) return;
    if (accountId !== null) {
      void refreshHistory();
      return;
    }
    const total = puzzle.moveCount;
    const fraction = solved ? 1 : total > 0 ? step / total : 0;
    const input: PuzzleHistoryInput = {
      puzzleId: puzzle.id,
      puzzleRating: puzzle.rating,
      themes: puzzle.themes,
      solved,
      score: fraction * (hinted ? 0.5 : 1),
      steps: solved ? total : step,
      hints: hintCount,
      ratingDelta
    };
    setHistory(prependPuzzleHistory(readPuzzleHistory(), input, Date.now()));
  };

  const handleMove = async (move: Readonly<MoveInput>): Promise<void> => {
    if (!puzzle || !fen || busy || attemptOver) return;
    setBusy(true);
    try {
      const result = await api.attemptPuzzle(puzzle.id, {
        move: moveToUci(move),
        step
      });
      setFen(result.fen);
      setLastMove(result.lastMove);
      // A rated attempt carries the account's new rating; repeats return null.
      if (result.rating) {
        setPuzzleRating({ rating: result.rating.rating, games: result.rating.games });
        setLastDelta(result.rating.delta);
      }
      // Signed-in counters come back with the result; anonymous play folds the
      // move into the browser's own counters.
      settleStats({ step, correct: result.correct, solved: result.solved }, result.stats);

      if (!result.correct) {
        // A wrong move settles the attempt, so a rated miss ends the puzzle. The
        // server accepts later moves but they can no longer move the rating.
        const rated = result.rating !== null;
        setAttemptOver(rated);
        recordAttempt(false, result.hinted, result.rating?.delta ?? null);
        const hintNote = result.hinted && result.rating ? ' Hint used: half rating credit.' : '';
        setFeedback({
          kind: 'wrong',
          text: `${
            rated
              ? `${result.message ?? 'That is not the move.'} This attempt was rated — start a new puzzle.`
              : (result.message ?? 'Not the move. Try again.')
          }${hintNote}`
        });
        return;
      }

      setStep(result.step);
      setHint(null);
      if (result.solved) {
        setAttemptOver(true);
        recordAttempt(true, result.hinted, result.rating?.delta ?? null);
      }
      const hintNote = result.hinted && result.rating ? ' Hint used: half rating credit.' : '';
      setFeedback({
        kind: result.solved ? 'solved' : 'correct',
        text: `${result.message ?? (result.solved ? 'Solved!' : 'Correct — keep going.')}${hintNote}`
      });
    } catch (failure) {
      setFeedback({ kind: 'wrong', text: errorMessage(failure) });
    } finally {
      setBusy(false);
    }
  };

  const requestHint = async (): Promise<void> => {
    if (!puzzle || busy || attemptOver) return;
    setBusy(true);
    setError(null);
    try {
      const { hint: next } = await api.puzzleHint(puzzle.id, step);
      setHint(next);
      setHintCount((current) => current + 1);
    } catch (failure) {
      setFeedback({ kind: 'wrong', text: errorMessage(failure) });
    } finally {
      setBusy(false);
    }
  };

  const install = async (): Promise<void> => {
    setError(null);
    try {
      const { puzzles } = await api.installPuzzles();
      setStatus(puzzles);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  const resetStats = async (): Promise<void> => {
    setError(null);
    if (accountId === null) {
      writeStats(EMPTY_PUZZLE_STATS);
      setStats(EMPTY_PUZZLE_STATS);
      return;
    }
    try {
      const { stats: cleared } = await api.resetPuzzleStats();
      const next = cleared ?? EMPTY_PUZZLE_STATS;
      writeStats(next);
      setStats(next);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  const clearHistory = async (): Promise<void> => {
    setError(null);
    if (accountId === null) {
      writePuzzleHistory([]);
      setHistory([]);
      return;
    }
    try {
      await api.clearPuzzleHistory();
      setHistory([]);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-480 flex-col px-3 pb-3 pt-2 sm:px-6">
      <h1 className="sr-only">Puzzles</h1>

      {status && status.phase === 'ready' ? (
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-3 lg:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-1 xl:grid-cols-[minmax(0,1fr)_480px]">
          <PuzzleBoard
            puzzle={puzzle}
            fen={fen}
            busy={busy}
            canMove={!busy && !attemptOver}
            lastMove={toMoveRecord(lastMove, puzzle?.solverColor ?? 'white')}
            hint={hint}
            onMove={(move) => {
              void handleMove(move);
            }}
          />

          <aside className="scroll-thin flex min-h-0 max-h-[42dvh] flex-col gap-3 overflow-y-auto lg:max-h-none">
            <div className="panel p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="chip chip-llm">{puzzleBadge(puzzle, origin)}</span>
                {origin && origin.meta.title.length > 0 && (
                  <span className="chip" title={origin.meta.title}>
                    {origin.meta.url ? (
                      <a
                        href={origin.meta.url}
                        target="_blank"
                        rel="noreferrer"
                        className="underline"
                      >
                        {origin.meta.title}
                      </a>
                    ) : (
                      origin.meta.title
                    )}
                  </span>
                )}
                {puzzleRating && (
                  <span
                    className="chip chip-llm"
                    title={`Your puzzle rating — ${puzzleRating.games} rated ${
                      puzzleRating.games === 1 ? 'attempt' : 'attempts'
                    }`}
                  >
                    ELO {puzzleRating.rating}
                    {lastDelta !== null && (
                      <span
                        className={
                          lastDelta > 0
                            ? 'text-accent-strong'
                            : lastDelta < 0
                              ? 'text-danger'
                              : 'text-muted'
                        }
                      >
                        {lastDelta > 0
                          ? ` (+${lastDelta})`
                          : lastDelta < 0
                            ? ` (${lastDelta})`
                            : ' (±0)'}
                      </span>
                    )}
                  </span>
                )}
                {puzzle?.themes.slice(0, 4).map((tag) => (
                  <span key={tag} className="chip">
                    {tag}
                  </span>
                ))}
              </div>

              {puzzle && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                  <span>
                    {puzzle.moveCount} {puzzle.moveCount === 1 ? 'move' : 'moves'}
                  </span>
                  {puzzle.plays > 0 && <span>· {puzzle.plays.toLocaleString('en-US')} plays</span>}
                  {puzzle.popularity !== 0 && <span>· popularity {puzzle.popularity}</span>}
                  {puzzle.publishedAt !== null && (
                    <span>· {new Date(puzzle.publishedAt).toISOString().slice(0, 10)}</span>
                  )}
                  {puzzle.openingTags.slice(0, 3).map((tag) => (
                    <span key={tag} className="chip">
                      {tag.replaceAll('_', ' ')}
                    </span>
                  ))}
                </div>
              )}

              {feedback.text.length > 0 && (
                <p
                  className={`mt-3 rounded-lg border px-3 py-2 text-sm ${
                    feedback.kind === 'wrong'
                      ? 'border-danger/40 bg-danger/10 text-red-200'
                      : 'border-accent/40 bg-accent/10 text-accent-strong'
                  }`}
                >
                  {feedback.text}
                </p>
              )}

              {hint && (
                <p className="mt-3 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-ink">
                  <span className="font-semibold">Hint: </span>
                  {hint.text}
                </p>
              )}

              {error && <p className="mt-3 text-sm text-danger">{error}</p>}

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-muted">
                  Rating
                  <select
                    className="input mt-1"
                    value={effectiveChoice}
                    onChange={(event) => {
                      setRatingChoice(event.target.value);
                    }}
                  >
                    {account && (
                      <option value="auto">
                        Auto ({puzzleRating ? puzzleRating.rating : 'your rating'})
                      </option>
                    )}
                    {RATINGS.map((value) => (
                      <option key={value} value={value}>
                        Around {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-muted">
                  Theme
                  <select
                    className="input mt-1"
                    value={theme}
                    onChange={(event) => {
                      setTheme(event.target.value);
                    }}
                  >
                    {THEMES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => {
                    void loadNext();
                  }}
                >
                  {attemptOver ? 'Next puzzle' : 'New puzzle'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy || attemptOver || !puzzle}
                  onClick={() => {
                    void requestHint();
                  }}
                  title="Hints halve this attempt's rating credit"
                >
                  Hint
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    void loadChessCom('daily');
                  }}
                >
                  Daily puzzle
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    void loadChessCom('random');
                  }}
                >
                  Random puzzle
                </button>
                {puzzle?.gameUrl && (
                  <a
                    className="btn btn-secondary"
                    href={puzzle.gameUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Source game
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    void resetStats();
                  }}
                >
                  Reset stats
                </button>
              </div>
            </div>

            <div className="panel grid grid-cols-2 gap-3 p-4 text-center sm:grid-cols-4">
              <Stat label="Solved" value={stats.solved} />
              <Stat label="Attempted" value={stats.attempted} />
              <Stat label="Streak" value={stats.streak} />
              <Stat label="Best" value={stats.bestStreak} />
            </div>

            <PuzzleHistoryPanel
              history={history}
              onClear={() => {
                void clearHistory();
              }}
            />

            <p className="text-[11px] leading-5 text-muted">
              {account
                ? 'Signed in: each puzzle moves your ELO at most once — a clean solve gains, and the first miss ends the attempt, costing less the further you got. A hint halves the rating credit.'
                : 'Sign in to keep your puzzle rating and counters across visits and browsers. Hints halve the rating credit on signed-in attempts.'}
            </p>

            <p className="text-[11px] leading-5 text-muted">
              {status.source
                ? `${status.source.name} · ${status.source.license} · ${status.source.sourceUrl}`
                : 'Puzzle data is stored locally.'}
            </p>
          </aside>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <PuzzleSetup status={status} error={error} onInstall={() => void install()} />
        </div>
      )}
    </div>
  );
}

function PuzzleBoard({
  puzzle,
  fen,
  busy,
  canMove,
  lastMove,
  hint,
  onMove
}: Readonly<{
  puzzle: PuzzleView | null;
  fen: string | null;
  busy: boolean;
  canMove: boolean;
  lastMove: MoveRecord | null;
  hint: PuzzleHint | null;
  onMove: (move: Readonly<MoveInput>) => void;
}>) {
  const { ref: boardSlotRef, size: boardSize } = useFitSquare();
  const hintSquare = hint && !hint.to ? (hint.from ?? null) : null;
  const hintArrows =
    hint?.from && hint.to ? [{ from: hint.from, to: hint.to, tone: 'enabled' as const }] : [];

  return (
    <section className="flex min-h-0 min-w-0 items-center justify-center">
      <div ref={boardSlotRef} className="flex h-full w-full items-center justify-center">
        <div className="w-full" style={boardSize > 0 ? { width: boardSize } : undefined}>
          {fen && puzzle ? (
            <Board
              position={fen}
              orientation={puzzle.solverColor}
              canMove={canMove}
              onMove={onMove}
              lastMove={lastMove}
              highlightSquare={hintSquare}
              arrows={hintArrows}
            />
          ) : (
            <div className="panel flex aspect-square items-center justify-center p-6 text-center text-sm text-muted">
              {busy ? 'Loading a puzzle…' : 'No puzzle matches those filters.'}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value }: Readonly<{ label: string; value: number }>) {
  return (
    <div>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
    </div>
  );
}

function PuzzleSetup({
  status,
  error,
  onInstall
}: Readonly<{ status: PuzzleStatus | null; error: string | null; onInstall: () => void }>) {
  const phase = status?.phase ?? 'idle';
  const progress = status?.progress ?? null;
  const percent = progress?.percent ?? null;
  const message = status?.error ?? error;

  const title =
    phase === 'downloading'
      ? 'Downloading the Lichess puzzle export'
      : phase === 'importing'
        ? 'Building the local puzzle index'
        : phase === 'failed'
          ? 'Puzzle setup failed'
          : phase === 'disabled'
            ? 'Puzzle training is disabled'
            : 'Download puzzles';

  const description =
    phase === 'downloading'
      ? 'The export is about 300 MB. It is downloaded once and reused on later boots.'
      : phase === 'importing'
        ? 'Reading the compressed export and keeping a stratified sample across themes.'
        : phase === 'failed'
          ? 'The download or import did not finish. Retry to start it again.'
          : phase === 'disabled'
            ? 'Start the server with downloads enabled to fetch the Lichess puzzles.'
            : 'Fetch the Lichess puzzle export (CC0) into the app data directory.';

  return (
    <div className="panel p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{description}</p>

      {progress && (phase === 'downloading' || phase === 'importing') && (
        <div className="mt-4">
          <div className="h-2 overflow-hidden rounded-full bg-panel-2">
            <div
              className={`h-full rounded-full bg-accent ${
                percent === null ? 'w-1/3 animate-pulse' : ''
              }`}
              style={percent === null ? undefined : { width: `${percent}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-muted">
            {phase === 'importing'
              ? `${progress.rows.toLocaleString()} puzzles indexed`
              : `${formatBytes(progress.receivedBytes)} downloaded`}
          </p>
        </div>
      )}

      {message && <p className="mt-3 text-sm text-danger">{message}</p>}

      {(phase === 'idle' || phase === 'failed') && (
        <button type="button" className="btn btn-primary mt-4" onClick={onInstall}>
          {phase === 'failed' ? 'Retry download' : 'Download puzzles'}
        </button>
      )}

      <p className="mt-4 text-[11px] leading-5 text-muted">
        Source: Lichess puzzles (CC0-1.0). The index is stored in the local SQLite database.
      </p>
    </div>
  );
}
