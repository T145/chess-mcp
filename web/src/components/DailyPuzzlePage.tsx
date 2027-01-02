import { useCallback, useEffect, useMemo, useState } from 'react';

import type { MoveInput } from '../../../src/shared/protocol';
import type {
  ChessComPuzzleMeta,
  ChessComPuzzleResponse,
  DailyPuzzleCalendarDay,
  PuzzleHint,
  PuzzleView
} from '../../../src/shared/puzzles';
import { api } from '../lib/api';
import { addDailyCompletion, readDailyCompletions } from '../lib/dailyCompletions';
import { errorMessage } from '../lib/errors';
import { moveToUci, toMoveRecord } from '../lib/puzzleMoves';
import { Link } from '../lib/router';
import { DailyPuzzleCalendar } from './DailyPuzzleCalendar';
import { PuzzleBoard } from './PuzzleBoard';

interface Feedback {
  readonly kind: 'correct' | 'wrong' | 'solved' | null;
  readonly text: string;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The UTC date a Chess.com puzzle belongs to, from its date-keyed id. */
function dayOfPuzzle(puzzle: Readonly<PuzzleView>): string | null {
  const prefix = 'chesscom-daily-';
  return puzzle.id.startsWith(prefix) ? puzzle.id.slice(prefix.length) : null;
}

function formatDay(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

/**
 * Chess.com's Daily Puzzle: today's puzzle by default, previous stored days
 * from the calendar, and a random past puzzle. Solving reveals the calendar,
 * whose completed days carry check marks.
 */
export function DailyPuzzlePage() {
  const today = todayUtc();
  const [selectedDate, setSelectedDate] = useState(today);
  const [puzzle, setPuzzle] = useState<PuzzleView | null>(null);
  const [meta, setMeta] = useState<ChessComPuzzleMeta | null>(null);
  const [fen, setFen] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [lastMove, setLastMove] = useState<PuzzleView['lastMove']>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({ kind: null, text: '' });
  const [hint, setHint] = useState<PuzzleHint | null>(null);
  const [attemptOver, setAttemptOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [calendarDays, setCalendarDays] = useState<DailyPuzzleCalendarDay[]>([]);
  const [localCompleted, setLocalCompleted] = useState<string[]>(() => readDailyCompletions());
  const [calendarRevealed, setCalendarRevealed] = useState(false);

  const completed = useMemo(() => {
    const dates = new Set<string>(localCompleted);
    for (const day of calendarDays) {
      if (day.completed) dates.add(day.date);
    }
    return dates;
  }, [calendarDays, localCompleted]);

  const refreshCalendar = useCallback(async (): Promise<void> => {
    try {
      const { days } = await api.getDailyCalendar();
      setCalendarDays([...days]);
    } catch {
      // The calendar is best-effort; solving and viewing still work without it.
    }
  }, []);

  const applyResponse = useCallback(
    (response: Readonly<ChessComPuzzleResponse>, fallbackDate: string): void => {
      const next = response.puzzle;
      setPuzzle(next);
      setMeta(response.meta);
      setFen(next.fen);
      setStep(0);
      setLastMove(next.lastMove);
      setFeedback({ kind: null, text: '' });
      setHint(null);
      setAttemptOver(false);
      setSelectedDate(dayOfPuzzle(next) ?? fallbackDate);
    },
    []
  );

  const loadDaily = useCallback(
    async (date: string): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        applyResponse(await api.getDailyPuzzle({ date }), date);
      } catch (failure) {
        setError(errorMessage(failure));
      } finally {
        setBusy(false);
      }
    },
    [applyResponse]
  );

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the initial daily puzzle is fetched from the server
    void loadDaily(todayUtc());
    void refreshCalendar();
  }, [loadDaily, refreshCalendar]);

  const loadRandom = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const response = await api.getRandomPuzzle();
      applyResponse(response, todayUtc());
      setCalendarRevealed(true);
      void refreshCalendar();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const selectDate = (date: string): void => {
    setCalendarRevealed(true);
    void loadDaily(date);
  };

  const handleMove = async (move: Readonly<MoveInput>): Promise<void> => {
    if (!puzzle || !fen || busy || attemptOver) return;
    setBusy(true);
    try {
      const result = await api.attemptPuzzle(puzzle.id, { move: moveToUci(move), step });
      setFen(result.fen);
      setLastMove(result.lastMove);
      if (!result.correct) {
        setFeedback({ kind: 'wrong', text: result.message ?? 'That is not the move.' });
        return;
      }
      setStep(result.step);
      setHint(null);
      if (result.solved) {
        setAttemptOver(true);
        const day = dayOfPuzzle(puzzle) ?? selectedDate;
        setLocalCompleted(addDailyCompletion(day));
        setCalendarRevealed(true);
        void refreshCalendar();
      }
      setFeedback({
        kind: result.solved ? 'solved' : 'correct',
        text: result.message ?? (result.solved ? 'Solved!' : 'Correct — keep going.')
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
    } catch (failure) {
      setFeedback({ kind: 'wrong', text: errorMessage(failure) });
    } finally {
      setBusy(false);
    }
  };

  const solved = completed.has(selectedDate);
  const showCalendar = calendarRevealed || solved;
  const title = meta && meta.title.length > 0 ? meta.title : (puzzle?.title ?? null);
  const titleUrl = meta?.url ?? puzzle?.sourceUrl ?? null;

  return (
    <div className="mx-auto flex h-full w-full max-w-480 flex-col px-3 pb-3 pt-2 sm:px-6">
      <h1 className="sr-only">Daily Puzzle</h1>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-3 lg:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-1 xl:grid-cols-[minmax(0,1fr)_480px]">
        <PuzzleBoard
          puzzle={puzzle}
          fen={fen}
          busy={busy}
          canMove={!busy && !attemptOver && puzzle !== null}
          lastMove={toMoveRecord(lastMove, puzzle?.solverColor ?? 'white')}
          hint={hint}
          onMove={(move) => {
            void handleMove(move);
          }}
        />

        <aside className="scroll-thin flex min-h-0 max-h-[42dvh] flex-col gap-3 overflow-y-auto lg:max-h-none">
          <div className="panel p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="chip chip-llm">Daily puzzle</span>
              <span className="chip">{formatDay(selectedDate)}</span>
              {solved && <span className="chip text-accent-strong">Solved ✓</span>}
              {title && (
                <span className="chip" title={title}>
                  {titleUrl ? (
                    <a href={titleUrl} target="_blank" rel="noreferrer" className="underline">
                      {title}
                    </a>
                  ) : (
                    title
                  )}
                </span>
              )}
            </div>

            {solved && feedback.kind === null && (
              <p className="mt-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-accent-strong">
                You solved this daily puzzle.
              </p>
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

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy || attemptOver || !puzzle}
                onClick={() => {
                  void requestHint();
                }}
              >
                Hint
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => {
                  void loadRandom();
                }}
                title="Fetch a random past Chess.com puzzle; it joins the puzzle pool and the calendar"
              >
                Random past puzzle
              </button>
              <Link to="/puzzles" className="btn btn-ghost">
                Practice puzzles
              </Link>
            </div>
          </div>

          {showCalendar && (
            <DailyPuzzleCalendar
              key={selectedDate}
              days={calendarDays}
              completed={completed}
              selectedDate={selectedDate}
              today={today}
              onSelect={selectDate}
            />
          )}

          <p className="text-[11px] leading-5 text-muted">
            One Chess.com daily puzzle per UTC day. Chess.com&rsquo;s public API serves
            today&rsquo;s puzzle and a random past one, so previous days are playable once they have
            been fetched and stored on this machine.
          </p>
        </aside>
      </div>
    </div>
  );
}
