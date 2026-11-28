import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  Course,
  CourseMoveInput,
  CourseProgress,
  Lesson,
  LessonStep,
  LessonVariation,
  QuizAttemptSummary,
  QuizItem
} from '../../../src/shared/course';
import { isStandardStart } from '../../../src/shared/openings';
import type { MoveInput, MoveRecord } from '../../../src/shared/protocol';
import { api } from '../lib/api';
import { courseAuthorPrompt, getCourseToken } from '../lib/courseAuth';
import { displayCourseTitle } from '../lib/courseDisplay';
import { getLearnerId } from '../lib/learner';
import { mergeCourse, mergeCourseProgress, removeCourse, useLive } from '../lib/live';
import { Link, navigate } from '../lib/router';
import { Board } from './Board';
import { CheckIcon, CopyIcon, HistoryIcon, SkipBackIcon, SkipForwardIcon, TrashIcon } from './Icons';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const COACH_DELAY_MS = 550;

function positions(startFen: string, moves: readonly string[]): string[] {
  try {
    const chess = new Chess(startFen);
    const fens = [chess.fen()];
    for (const move of moves) {
      chess.move(move);
      fens.push(chess.fen());
    }
    return fens;
  } catch {
    return [startFen];
  }
}

function sanArrow(fen: string, san: string): { from: string; to: string } | null {
  try {
    const chess = new Chess(fen);
    const played = chess.move(san.replace(/0/g, 'O'));
    return { from: played.from, to: played.to };
  } catch {
    return null;
  }
}

function moveRecord(startFen: string, moves: readonly string[], ply: number): MoveRecord | null {
  if (ply <= 0 || ply > moves.length) return null;
  try {
    const chess = new Chess(startFen);
    for (let index = 0; index < ply - 1; index += 1) {
      const move = moves[index];
      if (!move) return null;
      chess.move(move);
    }
    const san = moves[ply - 1];
    if (!san) return null;
    const played = chess.move(san);
    return {
      san: played.san,
      from: played.from,
      to: played.to,
      color: played.color === 'w' ? 'white' : 'black',
      ...(played.promotion ? { promotion: played.promotion } : {})
    };
  } catch {
    return null;
  }
}

function stepKey(lessonId: string, ply: number): string {
  return `${lessonId}:${ply}`;
}

function emptyProgress(courseId: string, learnerId: string): CourseProgress {
  return { courseId, learnerId, completed: [], quiz: {}, updatedAt: 0 };
}

interface Feedback {
  kind: 'ok' | 'bad' | 'info';
  title: string;
  detail?: string;
}

interface QuizResult {
  id: string;
  correct: boolean;
  correctAnswer: string;
  chosen: string | null;
}

function feedbackClass(kind: Feedback['kind']): string {
  if (kind === 'ok') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100';
  if (kind === 'bad') return 'border-rose-500/40 bg-rose-500/10 text-rose-100';
  return 'border-line bg-panel-2 text-muted';
}

function tabClass(active: boolean): string {
  return `relative shrink-0 px-4 py-2.5 text-xs font-semibold transition-colors ${
    active
      ? 'text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-accent'
      : 'text-muted hover:text-ink'
  }`;
}

interface QuizCardProps {
  quiz: QuizItem;
  summary: QuizAttemptSummary | undefined;
  result: QuizResult | null;
  busy: boolean;
  active: boolean;
  onStartMove: () => void;
  onAnswer: (quiz: QuizItem, answer: CourseMoveInput, chosen: string | null) => void;
}

function QuizCard({
  quiz,
  summary,
  result,
  busy,
  active,
  onStartMove,
  onAnswer
}: QuizCardProps) {
  return (
    <div className="rounded-lg border border-line bg-panel-2 p-2.5">
      <div className="flex items-center gap-2">
        <span className={`chip ${quiz.kind === 'move' ? 'chip-open' : 'chip-llm'}`}>
          {quiz.kind}
        </span>
        <span className="ml-auto text-[10px] text-muted">
          {summary ? `${summary.correct}/${summary.attempts}` : 'new'}
        </span>
      </div>
      <p className="mt-1 text-xs leading-5 text-ink">{quiz.prompt}</p>

      {quiz.kind === 'move' ? (
        <>
          {active ? (
            <p className="mt-1.5 text-[11px] text-accent-strong">
              Play your answer on the board.
            </p>
          ) : (
            <button
              type="button"
              className="btn btn-secondary mt-2 w-full py-1 text-[11px]"
              disabled={busy}
              onClick={onStartMove}
            >
              Answer on the board
            </button>
          )}
          {result && (
            <p
              className={`mt-1.5 text-[11px] ${
                result.correct ? 'text-emerald-200' : 'text-rose-200'
              }`}
            >
              {result.correct ? 'Correct.' : `Answer: ${result.correctAnswer}`}
            </p>
          )}
        </>
      ) : (
        <div className="mt-2 grid gap-1.5">
          {quiz.options.map((option) => {
            const state =
              result && option.id === result.correctAnswer
                ? 'correct'
                : result && option.id === result.chosen
                  ? 'wrong'
                  : 'idle';
            const tone =
              state === 'correct'
                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-100'
                : state === 'wrong'
                  ? 'border-rose-500/50 bg-rose-500/10 text-rose-100'
                  : 'border-line bg-panel hover:bg-white/10';
            return (
              <button
                key={option.id}
                type="button"
                className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors ${tone}`}
                disabled={busy}
                onClick={() => onAnswer(quiz, option.id, option.id)}
              >
                {option.text}
              </button>
            );
          })}
        </div>
      )}

      {result && quiz.explanation && (
        <p className="mt-1.5 text-[10px] leading-4 text-muted">{quiz.explanation}</p>
      )}
    </div>
  );
}

export function CourseView({ courseId }: { courseId: string }) {
  const { courses, coursesLoaded } = useLive();
  const course = courses[courseId];

  if (!course) {
    if (!coursesLoaded) {
      return (
        <div className="mx-auto max-w-5xl px-4 py-16">
          <div className="h-8 w-52 animate-pulse rounded-lg bg-panel" />
          <div className="mt-6 aspect-square w-full max-w-2xl animate-pulse rounded-2xl bg-panel" />
        </div>
      );
    }
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="text-2xl font-semibold">Course not found</h1>
        <p className="mt-2 text-sm text-muted">
          It may have been deleted, or course authoring is disabled on this server.
        </p>
        <Link to="/classroom" className="btn btn-primary mt-6">
          Back to classroom
        </Link>
      </div>
    );
  }

  return <CourseSession key={course.id} course={course} />;
}

function CourseSession({ course }: { course: Course }) {
  const { progress: liveProgress } = useLive();
  const learnerId = useMemo(() => getLearnerId(), []);
  const progress = useMemo(
    () => liveProgress[course.id] ?? emptyProgress(course.id, learnerId),
    [course.id, learnerId, liveProgress]
  );

  const [tab, setTab] = useState<'lessons' | 'history'>('lessons');
  const [lessonIndex, setLessonIndex] = useState(0);
  const [ply, setPly] = useState(0);
  const [variationView, setVariationView] = useState<{ id: string; ply: number } | null>(null);
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [lastQuiz, setLastQuiz] = useState<QuizResult | null>(null);
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [copied, setCopied] = useState(false);
  const [orientation, setOrientation] = useState<'white' | 'black'>(course.side);
  const [trackedLessonId, setTrackedLessonId] = useState<string | null>(null);

  const lesson: Lesson | null =
    course.lessons[Math.min(lessonIndex, Math.max(0, course.lessons.length - 1))] ?? null;
  const lessonId = lesson?.id ?? null;

  // Adjust state during render when the selected lesson changes, rather than in
  // an effect (the same pattern Board uses for a new FEN).
  if (trackedLessonId !== lessonId) {
    setTrackedLessonId(lessonId);
    setPly(0);
    setVariationView(null);
    setActiveQuizId(null);
    setFeedback(null);
    setLastQuiz(null);
    setHint(false);
    setOrientation(lesson?.side ?? course.side);
  }
  const fens = useMemo(
    () => (lesson ? positions(lesson.startFen, lesson.moves) : [START_FEN]),
    [lesson]
  );
  const stepByPly = useMemo(() => {
    const map = new Map<number, LessonStep>();
    for (const step of lesson?.steps ?? []) map.set(step.ply, step);
    return map;
  }, [lesson]);
  const activeQuiz = activeQuizId
    ? (course.quizzes.find((quiz) => quiz.id === activeQuizId) ?? null)
    : null;
  const variation: LessonVariation | null =
    variationView && lesson
      ? (lesson.variations?.find((candidate) => candidate.id === variationView.id) ?? null)
      : null;
  const variationFens = useMemo(() => {
    if (!lesson || !variation) return [];
    const base = fens[variation.fromPly];
    return base ? positions(base, variation.moves) : [];
  }, [fens, lesson, variation]);

  const currentStep = !variation && !activeQuiz ? (stepByPly.get(ply + 1) ?? null) : null;
  const quizFen = activeQuiz?.kind === 'move' ? activeQuiz.fen : null;
  const boardFen =
    quizFen ??
    (variation && variationFens[variationView?.ply ?? 0]) ??
    fens[ply] ??
    fens[0] ??
    START_FEN;

  const boardLastMove = useMemo(() => {
    if (activeQuiz) return null;
    if (variation) {
      const base = fens[variation.fromPly];
      return base ? moveRecord(base, variation.moves, variationView?.ply ?? 0) : null;
    }
    return lesson ? moveRecord(lesson.startFen, lesson.moves, ply) : null;
  }, [activeQuiz, fens, lesson, ply, variation, variationView]);

  const hintArrow = useMemo(() => {
    if (!hint || !currentStep) return null;
    const san = currentStep.expected[0];
    const fen = fens[ply];
    return san && fen ? sanArrow(fen, san) : null;
  }, [currentStep, fens, hint, ply]);

  const canMove =
    !busy &&
    !variation &&
    (activeQuiz ? activeQuiz.kind === 'move' : tab === 'lessons' && Boolean(currentStep));
  const mainlineComplete = Boolean(lesson && ply >= lesson.moves.length);

  const completed = useMemo(() => new Set(progress.completed), [progress.completed]);
  const doneSteps = lesson
    ? lesson.steps.filter((step) => completed.has(stepKey(lesson.id, step.ply))).length
    : 0;
  const correctQuizzes = course.quizzes.filter(
    (quiz) => (progress.quiz[quiz.id]?.correct ?? 0) > 0
  ).length;
  const lessonQuizzes = useMemo(
    () => (lesson ? course.quizzes.filter((quiz) => quiz.lessonId === lesson.id) : []),
    [course.quizzes, lesson]
  );
  const courseReviewQuizzes = useMemo(
    () =>
      lessonIndex === course.lessons.length - 1
        ? course.quizzes.filter((quiz) => !quiz.lessonId)
        : [],
    [course.lessons.length, course.quizzes, lessonIndex]
  );

  const token = useMemo(() => getCourseToken(course.id), [course.id]);
  const authorPrompt = useMemo(
    () => (token ? courseAuthorPrompt(window.location.origin, course.id, token, course.title) : null),
    [course.id, course.title, token]
  );

  useEffect(() => {
    let active = true;
    void api
      .getCourseProgress(course.id, learnerId)
      .then(({ progress: loaded }) => {
        if (active) mergeCourseProgress(loaded);
        return undefined;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [course.id, learnerId]);

  // Play the coach's reply automatically until the next prompt.
  useEffect(() => {
    if (!lesson || variation || activeQuiz) return undefined;
    if (ply >= lesson.moves.length || stepByPly.has(ply + 1)) return undefined;
    const timer = window.setTimeout(() => {
      setPly((current) => Math.min(current + 1, lesson.moves.length));
    }, COACH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [activeQuiz, lesson, ply, stepByPly, variation]);

  const submitStep = useCallback(
    async (step: LessonStep, move: CourseMoveInput): Promise<void> => {
      if (!lesson) return;
      setBusy(true);
      setError(null);
      setHint(false);
      try {
        const result = await api.attemptStep(course.id, lesson.id, {
          learnerId,
          ply: step.ply,
          move
        });
        mergeCourseProgress(result.progress);
        if (result.accepted) {
          setPly(step.ply);
          setFeedback({
            kind: 'ok',
            title: `Correct: ${result.playedSan}`,
            ...(result.explanation ? { detail: result.explanation } : {})
          });
        } else {
          setEpoch((value) => value + 1);
          setFeedback({
            kind: 'bad',
            title: 'Not the move here.',
            detail: result.hint ?? 'Try again, or use Hint.'
          });
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setBusy(false);
      }
    },
    [course.id, learnerId, lesson]
  );

  const submitQuiz = useCallback(
    async (quiz: QuizItem, answer: CourseMoveInput, chosen: string | null): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        const result = await api.answerQuiz(course.id, quiz.id, { learnerId, answer });
        mergeCourseProgress(result.progress);
        setLastQuiz({
          id: quiz.id,
          correct: result.correct,
          correctAnswer: result.correctAnswer,
          chosen
        });
        setFeedback({
          kind: result.correct ? 'ok' : 'bad',
          title: result.correct ? 'Correct!' : 'Not quite.',
          detail: result.explanation ?? `Answer: ${result.correctAnswer}`
        });
        // A quiz answer is never committed to the board, so snap back even when
        // it was correct (the feedback panel shows what happened).
        if (quiz.kind === 'move') setEpoch((value) => value + 1);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setBusy(false);
      }
    },
    [course.id, learnerId]
  );

  const handleMove = useCallback(
    (move: MoveInput): void => {
      if (busy) return;
      if (activeQuiz?.kind === 'move') {
        void submitQuiz(activeQuiz, move, null);
        return;
      }
      if (tab === 'lessons' && currentStep) void submitStep(currentStep, move);
    },
    [activeQuiz, busy, currentStep, submitQuiz, submitStep, tab]
  );

  const copyPrompt = useCallback((): void => {
    if (!authorPrompt) return;
    void navigator.clipboard
      .writeText(authorPrompt)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1_600);
        return undefined;
      })
      .catch(() => setCopied(false));
  }, [authorPrompt]);

  const publish = useCallback((): void => {
    if (!token) return;
    setBusy(true);
    setError(null);
    void api
      .publishCourse(course.id, token)
      .then(({ course: published }) => {
        mergeCourse(published);
        return undefined;
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => setBusy(false));
  }, [course.id, token]);

  const remove = useCallback((): void => {
    if (!window.confirm('Delete this course for everyone?')) return;
    setBusy(true);
    setError(null);
    void api
      .deleteCourse(course.id)
      .then(() => {
        removeCourse(course.id);
        navigate('/classroom');
        return undefined;
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause));
        setBusy(false);
      });
  }, [course.id]);

  const selectLesson = useCallback((index: number): void => {
    setLessonIndex(index);
    setTab('lessons');
  }, []);

  const switchTab = useCallback(
    (next: 'lessons' | 'history'): void => {
      setTab(next);
      setFeedback(null);
      setVariationView(null);
      setHint(false);
      setOrientation(lesson?.side ?? course.side);
      if (next !== 'lessons') setActiveQuizId(null);
    },
    [course.side, lesson]
  );

  const openVariation = useCallback(
    (entry: LessonVariation): void => {
      setActiveQuizId(null);
      setVariationView({ id: entry.id, ply: 0 });
      setOrientation(entry.side ?? lesson?.side ?? course.side);
      setFeedback(null);
      setHint(false);
    },
    [course.side, lesson]
  );

  const closeVariation = useCallback((): void => {
    setVariationView(null);
    setOrientation(lesson?.side ?? course.side);
  }, [course.side, lesson]);

  const promptCard = authorPrompt ? (
    <div className="rounded-lg border border-line bg-panel-2 p-2.5">
      <div className="flex items-center gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wider">Author prompt</p>
        <button
          type="button"
          className="btn btn-ghost ml-auto px-2 py-1 text-[11px]"
          onClick={copyPrompt}
        >
          {copied ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-4 text-muted">
        {authorPrompt}
      </pre>
    </div>
  ) : null;

  const quizCard = (quiz: QuizItem) => (
    <QuizCard
      key={quiz.id}
      quiz={quiz}
      summary={progress.quiz[quiz.id]}
      result={lastQuiz?.id === quiz.id ? lastQuiz : null}
      busy={busy}
      active={activeQuiz?.id === quiz.id}
      onStartMove={() => {
        setActiveQuizId(quiz.id);
        setVariationView(null);
        setFeedback(null);
        setHint(false);
      }}
      onAnswer={submitQuiz}
    />
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-3 pb-10 pt-2 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 flex-1 text-2xl font-semibold tracking-tight">
          {displayCourseTitle(course)}
        </h1>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className="btn btn-ghost px-2 py-1 text-xs"
            onClick={() => setOrientation((current) => (current === 'white' ? 'black' : 'white'))}
            title="Flip board"
          >
            Flip
          </button>
          <button
            type="button"
            className="btn btn-ghost px-2 py-1 text-xs text-muted hover:text-red-300"
            onClick={remove}
            disabled={busy}
            title="Delete course"
            aria-label="Delete course"
          >
            <TrashIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {course.status === 'draft' && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100/90">
          <span className="font-semibold">Draft.</span>
          <span>
            {course.lessons.length === 0
              ? 'Ask the authoring agent to add lessons.'
              : 'Ask the authoring agent to publish when the lessons are ready.'}
          </span>
          {authorPrompt && (
            <button
              type="button"
              className="btn btn-secondary ml-auto px-2.5 py-1 text-[11px]"
              onClick={copyPrompt}
            >
              {copied ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
              {copied ? 'Prompt copied' : 'Copy agent prompt'}
            </button>
          )}
          {token && (
            <button
              type="button"
              className={`btn btn-primary px-2.5 py-1 text-[11px] ${authorPrompt ? '' : 'ml-auto'}`}
              onClick={publish}
              disabled={busy || course.lessons.length === 0}
              title={
                course.lessons.length === 0
                  ? 'Add at least one lesson before publishing'
                  : 'Publish this course'
              }
            >
              Publish
            </button>
          )}
        </div>
      )}

      <div className="mt-3 grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <section className="min-w-0">
          <div className="mx-auto w-full max-w-160">
            <div className="mb-1.5 flex min-h-6 flex-wrap items-center gap-2 text-[11px] text-muted">
              {variation ? (
                <>
                  <span className="chip chip-llm">Variation</span>
                  <span className="font-semibold text-ink">{variation.title}</span>
                  <span className="truncate font-mono">
                    {variation.moves.slice(0, variationView?.ply ?? 0).join(' ')}
                  </span>
                  {(variation.side ?? lesson?.side) && (
                    <span className="chip">as {variation.side ?? lesson?.side}</span>
                  )}
                  {variation.comment && (
                    <span className="basis-full text-[11px] text-muted">{variation.comment}</span>
                  )}
                </>
              ) : activeQuiz ? (
                <>
                  <span className="chip chip-open">Quiz</span>
                  <span className="min-w-0 truncate">{activeQuiz.prompt}</span>
                </>
              ) : lesson ? (
                <>
                  <span className="chip">{lesson.title}</span>
                  <span>
                    {ply} / {lesson.moves.length} plies
                  </span>
                  {currentStep && <span className="chip chip-open">Your move</span>}
                  {lesson.side && lesson.side !== course.side && (
                    <span className="chip">as {lesson.side}</span>
                  )}
                </>
              ) : (
                <span>No lesson selected</span>
              )}
            </div>

            <Board
              key={`${lessonId ?? 'none'}-${epoch}-${activeQuiz?.id ?? 'lesson'}-${variation?.id ?? 'main'}`}
              position={boardFen}
              orientation={orientation}
              canMove={canMove}
              onMove={handleMove}
              lastMove={boardLastMove}
              bestMove={hintArrow}
            />

          </div>
        </section>

        <aside className="flex min-h-0 flex-col gap-2.5">
          <div className="panel flex flex-col overflow-hidden lg:max-h-[calc(100dvh-180px)]">
            <div className="flex shrink-0 items-stretch border-b border-line">
              <button
                type="button"
                aria-pressed={tab === 'lessons'}
                className={tabClass(tab === 'lessons')}
                onClick={() => switchTab('lessons')}
              >
                Lessons
              </button>
              <button
                type="button"
                aria-pressed={tab === 'history'}
                className={tabClass(tab === 'history')}
                onClick={() => switchTab('history')}
              >
                History
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold">
                  {lesson?.title ?? 'No lesson yet'}
                </p>
                <p className="truncate text-[11px] text-muted">
                  {lesson
                    ? `${doneSteps}/${lesson.steps.length} steps · ${course.quizzes.length} quizzes`
                    : 'Waiting for the authoring agent'}
                </p>
              </div>
              <div className="ml-auto flex shrink-0 gap-1">
                {lesson && (
                  <span className="chip">
                    {doneSteps}/{lesson.steps.length}
                  </span>
                )}
                {course.quizzes.length > 0 && (
                  <span className="chip">
                    {correctQuizzes}/{course.quizzes.length}
                  </span>
                )}
              </div>
            </div>

            {feedback && (
              <div
                className={`shrink-0 border-b px-3 py-2 text-[11px] leading-4 ${feedbackClass(feedback.kind)}`}
              >
                <p className="font-semibold">{feedback.title}</p>
                {feedback.detail && <p className="mt-0.5">{feedback.detail}</p>}
              </div>
            )}

            <div className="scroll-thin min-h-0 space-y-3 overflow-y-auto p-3 text-xs leading-5 text-muted">
              {tab === 'lessons' ? (
                course.lessons.length === 0 ? (
                  <div className="rounded-lg border border-line bg-panel-2 p-3">
                    <p className="font-semibold text-ink">No lessons yet</p>
                    <p className="mt-1">
                      Give the author prompt to your MCP agent, then watch the lessons appear here.
                    </p>
                    {promptCard && <div className="mt-2">{promptCard}</div>}
                  </div>
                ) : lesson ? (
                  <>
                    {course.lessons.length > 1 && (
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider">
                          Lesson
                        </span>
                        <select
                          className="input py-1.5 text-xs"
                          value={Math.min(lessonIndex, course.lessons.length - 1)}
                          onChange={(event) => selectLesson(Number(event.target.value))}
                        >
                          {course.lessons.map((entry, index) => (
                            <option key={entry.id} value={index}>
                              {index + 1}. {entry.title}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <div>
                      <h2 className="text-sm font-semibold text-ink">{lesson.title}</h2>
                      {lesson.intro && <p className="mt-1 text-[11px] leading-4">{lesson.intro}</p>}
                      <p className="mt-1 text-[11px]">
                        {doneSteps}/{lesson.steps.length} steps complete
                        {!isStandardStart(lesson.startFen) && ' · custom start position'}
                      </p>
                    </div>

                    {course.status === 'draft' && promptCard}

                    {currentStep ? (
                      <div className="rounded-lg border border-accent/40 bg-accent/10 p-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-accent-strong">
                          Ply {currentStep.ply}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-ink">{currentStep.prompt}</p>
                        {hint && (
                          <p className="mt-1.5 text-[11px] text-muted">
                            {currentStep.hint ??
                              (currentStep.expected[0]
                                ? `Try ${currentStep.expected[0]}.`
                                : 'No hint for this step.')}
                          </p>
                        )}
                      </div>
                    ) : ply < lesson.moves.length ? (
                      <div className="rounded-lg border border-line bg-panel-2 p-2.5 text-[11px]">
                        Coach is playing the mainline reply…
                      </div>
                    ) : (
                      <div className="rounded-lg border border-line bg-panel-2 p-2.5 text-[11px]">
                        Mainline complete. Replay the lesson or open the quiz tab.
                      </div>
                    )}

                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider">Steps</p>
                      <ul className="mt-1.5 space-y-1">
                        {lesson.steps.map((step) => {
                          const done = completed.has(stepKey(lesson.id, step.ply));
                          return (
                            <li key={step.ply}>
                              <button
                                type="button"
                                className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left transition-colors hover:bg-white/10"
                                onClick={() => {
                                  setPly(Math.max(0, step.ply - 1));
                                  setVariationView(null);
                                  setActiveQuizId(null);
                                  setFeedback(null);
                                  setHint(false);
                                }}
                              >
                                <span
                                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                                    done
                                      ? 'bg-emerald-500/20 text-emerald-200'
                                      : 'bg-panel-2 text-muted'
                                  }`}
                                >
                                  {done ? <CheckIcon className="h-3 w-3" /> : step.ply}
                                </span>
                                <span className="min-w-0 flex-1 truncate">{step.prompt}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {lesson.steps.length === 0 && (
                        <p className="mt-1.5 text-[11px]">
                          No prompts yet — this lesson only plays the mainline.
                        </p>
                      )}
                    </div>

                    {lesson.variations && lesson.variations.length > 0 && (
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider">Variations</p>
                        <ul className="mt-1.5 space-y-1">
                          {lesson.variations.map((entry) => (
                            <li
                              key={entry.id}
                              className="flex items-center gap-2 rounded border border-line bg-panel-2 px-2 py-1.5"
                            >
                              <span className="min-w-0 flex-1 truncate text-[11px] text-ink">
                                {entry.title}
                              </span>
                              <span className="text-[10px] text-muted">
                                from ply {entry.fromPly}
                              </span>
                              <button
                                type="button"
                                className="btn btn-ghost px-2 py-0.5 text-[11px]"
                                onClick={() => openVariation(entry)}
                              >
                                View
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {lessonQuizzes.length > 0 && (
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider">
                          Lesson review
                        </p>
                        <div className="mt-1.5 space-y-2">{lessonQuizzes.map(quizCard)}</div>
                      </div>
                    )}

                    {courseReviewQuizzes.length > 0 && (
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider">
                          Course review
                        </p>
                        <div className="mt-1.5 space-y-2">{courseReviewQuizzes.map(quizCard)}</div>
                      </div>
                    )}
                  </>
                ) : null
              ) : (
                <div className="space-y-3">
                  <section>
                    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                      <HistoryIcon className="h-3.5 w-3.5" />
                      Lesson history
                    </p>
                    {lesson?.history ? (
                      <p className="mt-1.5 whitespace-pre-line text-[11px] leading-5 text-ink">
                        {lesson.history}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[11px]">
                        No lesson history yet. The author can add it when writing the lesson.
                      </p>
                    )}
                  </section>

                  <section>
                    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                      <HistoryIcon className="h-3.5 w-3.5" />
                      Course history
                    </p>
                    {course.history ? (
                      <p className="mt-1.5 whitespace-pre-line text-[11px] leading-5 text-ink">
                        {course.history}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[11px]">
                        No course history yet. The author can set it with set_course_history on the
                        course MCP endpoint.
                      </p>
                    )}
                  </section>
                </div>
              )}
            </div>
          </div>

          <div className="shrink-0 rounded-xl border border-line bg-panel p-2">
            {variation ? (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className="btn btn-secondary flex-1 py-2"
                  disabled={(variationView?.ply ?? 0) <= 0}
                  onClick={() =>
                    setVariationView((current) =>
                      current ? { ...current, ply: Math.max(0, current.ply - 1) } : current
                    )
                  }
                  aria-label="Previous variation move"
                  title="Previous variation move"
                >
                  <SkipBackIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary flex-1 py-2"
                  disabled={(variationView?.ply ?? 0) >= variation.moves.length}
                  onClick={() =>
                    setVariationView((current) =>
                      current
                        ? { ...current, ply: Math.min(variation.moves.length, current.ply + 1) }
                        : current
                    )
                  }
                  aria-label="Next variation move"
                  title="Next variation move"
                >
                  <SkipForwardIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost flex-2 py-2 text-xs"
                  onClick={closeVariation}
                >
                  Back to mainline
                </button>
              </div>
            ) : activeQuiz ? (
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[11px] text-muted">
                  {activeQuiz.kind === 'move'
                    ? 'Play your answer on the board.'
                    : 'Choose an option in the quiz panel.'}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-1.5 text-xs"
                  onClick={() => {
                    setActiveQuizId(null);
                    setFeedback(null);
                  }}
                >
                  Close quiz
                </button>
              </div>
            ) : lesson ? (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className="btn btn-secondary flex-1 py-2"
                  disabled={lessonIndex <= 0}
                  onClick={() => selectLesson(lessonIndex - 1)}
                  aria-label="Previous lesson"
                  title="Previous lesson"
                >
                  <SkipBackIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary flex-2 py-2 text-xs"
                  disabled={mainlineComplete ? false : !currentStep || busy}
                  onClick={() => {
                    if (mainlineComplete) {
                      setPly(0);
                      setFeedback(null);
                      return;
                    }
                    setHint(true);
                  }}
                  title={
                    mainlineComplete ? 'Replay this lesson from the start' : 'Shows the move on the board.'
                  }
                >
                  {mainlineComplete ? 'Replay' : 'Hint'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary flex-1 py-2"
                  disabled={lessonIndex >= course.lessons.length - 1}
                  onClick={() => selectLesson(lessonIndex + 1)}
                  aria-label="Next lesson"
                  title="Next lesson"
                >
                  <SkipForwardIcon className="h-4 w-4" />
                </button>
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}

