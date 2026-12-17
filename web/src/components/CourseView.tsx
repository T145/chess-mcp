import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  Course,
  CourseMoveInput,
  Lesson,
  LessonStep,
  QuizItem
} from '../../../src/shared/course';
import { isStandardStart } from '../../../src/shared/openings';
import type { MoveInput, MoveRecord } from '../../../src/shared/protocol';
import type { StoredAccount } from '../lib/account';
import { api } from '../lib/api';
import { courseAuthorPrompt, getCourseToken } from '../lib/courseAuth';
import { displayCourseTitle } from '../lib/courseDisplay';
import {
  appliedMove,
  clearResume,
  emptyProgress,
  loadResume,
  moveRecord,
  positions,
  sanArrow,
  saveResume,
  START_FEN,
  stepKey
} from '../lib/coursePlay';
import { getLearnerId } from '../lib/learner';
import { mergeCourse, mergeCourseProgress, removeCourse, useLive } from '../lib/live';
import { navigate } from '../lib/router';
import { useAsyncAction } from '../lib/useAsyncAction';
import { useBoardOrientation } from '../lib/useBoardOrientation';
import { useCopyToClipboard } from '../lib/useCopyToClipboard';
import { Board } from './Board';
import { CopyButton } from './CopyButton';
import { DeleteButton } from './DeleteButton';
import { HistoryTab } from './course/HistoryTab';
import { QuizCard, type QuizResult } from './course/QuizCard';
import { CheckIcon, SkipBackIcon, SkipForwardIcon } from './Icons';
import { PanelTabs } from './PanelTabs';
import { ErrorBanner, NotFoundState, ViewSkeleton } from './ViewState';

const COACH_DELAY_MS = 550;

interface Feedback {
  kind: 'ok' | 'bad' | 'info';
  title: string;
  detail?: string;
}

/** The move a learner just played on a move quiz, kept so the board shows it. */
interface QuizPlay {
  readonly quizId: string;
  readonly fen: string;
  readonly lastMove: MoveRecord;
}

/** Drop a quiz's stored result so a new attempt never inherits an old verdict. */
function clearQuizResult(
  results: Readonly<Record<string, QuizResult>>,
  quizId: string
): Record<string, QuizResult> {
  const next = { ...results };
  delete next[quizId];
  return next;
}

function feedbackClass(kind: Feedback['kind']): string {
  if (kind === 'ok') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100';
  if (kind === 'bad') return 'border-rose-500/40 bg-rose-500/10 text-rose-100';
  return 'border-line bg-panel-2 text-muted';
}

export function CourseView({
  courseId,
  account
}: Readonly<{ courseId: string; account: StoredAccount | null }>) {
  const { courses, coursesLoaded } = useLive();
  const course = courses[courseId];

  if (!course) {
    if (!coursesLoaded) return <ViewSkeleton />;
    return (
      <NotFoundState
        title="Course not found"
        description="It may have been deleted, or course authoring is disabled on this server."
        to="/classroom"
        action="Back to classroom"
      />
    );
  }

  return <CourseSession key={course.id} course={course} account={account} />;
}

function CourseSession({
  course,
  account
}: Readonly<{ course: Course; account: StoredAccount | null }>) {
  const { progress: liveProgress } = useLive();
  const learnerId = useMemo(() => account?.id ?? getLearnerId(), [account?.id]);
  const progress = useMemo(
    () => liveProgress[course.id] ?? emptyProgress(course.id, learnerId),
    [course.id, learnerId, liveProgress]
  );

  const [tab, setTab] = useState<'lessons' | 'history'>('lessons');
  const initialResume = useMemo(() => loadResume(course.id), [course.id]);
  const initialLessonIndex = useMemo(() => {
    if (!initialResume) return 0;
    const index = course.lessons.findIndex((entry) => entry.id === initialResume.lessonId);
    return Math.max(index, 0);
  }, [course.lessons, initialResume]);
  const initialPly = useMemo(() => {
    const entry = course.lessons[initialLessonIndex];
    return entry ? Math.min(initialResume?.ply ?? 0, entry.moves.length) : 0;
  }, [course.lessons, initialLessonIndex, initialResume]);
  const [lessonIndex, setLessonIndex] = useState(initialLessonIndex);
  const [ply, setPly] = useState(initialPly);
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [quizPlay, setQuizPlay] = useState<QuizPlay | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [quizResults, setQuizResults] = useState<Record<string, QuizResult>>({});
  const [hint, setHint] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const { busy, error, run } = useAsyncAction();
  const { copiedKey, copy } = useCopyToClipboard();
  const copied = copiedKey !== null;
  const { orientation, setOrientation, flip } = useBoardOrientation(
    course.lessons[initialLessonIndex]?.side ?? course.side
  );
  const [trackedLessonId, setTrackedLessonId] = useState<string | null>(
    course.lessons[initialLessonIndex]?.id ?? null
  );

  const lesson: Lesson | null =
    course.lessons[Math.min(lessonIndex, Math.max(0, course.lessons.length - 1))] ?? null;
  const lessonId = lesson?.id ?? null;

  // Adjust state during render when the selected lesson changes, rather than in
  // an effect (the same pattern Board uses for a new FEN).
  if (trackedLessonId !== lessonId) {
    setTrackedLessonId(lessonId);
    setPly(0);
    setActiveQuizId(null);
    setQuizPlay(null);
    setFeedback(null);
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

  const currentStep = activeQuiz ? null : (stepByPly.get(ply + 1) ?? null);
  const quizFen = activeQuiz?.kind === 'move' ? activeQuiz.fen : null;
  // A quiz answer stays on the board (with its last-move highlight) until the
  // learner retries, so they can see exactly which move was graded.
  const activeQuizPlay = activeQuiz && quizPlay?.quizId === activeQuiz.id ? quizPlay : null;
  const boardFen = activeQuizPlay?.fen ?? quizFen ?? fens[ply] ?? fens[0] ?? START_FEN;

  const boardLastMove = useMemo(() => {
    if (activeQuizPlay) return activeQuizPlay.lastMove;
    if (activeQuiz) return null;
    return lesson ? moveRecord(lesson.startFen, lesson.moves, ply) : null;
  }, [activeQuiz, activeQuizPlay, lesson, ply]);

  const hintArrow = useMemo(() => {
    if (!hint || !currentStep) return null;
    const san = currentStep.expected[0];
    const fen = fens[ply];
    return san && fen ? sanArrow(fen, san) : null;
  }, [currentStep, fens, hint, ply]);

  /** Clear the current prompt's feedback and hint. */
  const clearPrompt = useCallback((): void => {
    setFeedback(null);
    setHint(false);
  }, []);

  const canMove =
    !busy &&
    (activeQuiz
      ? activeQuiz.kind === 'move' && !activeQuizPlay
      : tab === 'lessons' && Boolean(currentStep));
  const mainlineComplete = Boolean(lesson && ply >= lesson.moves.length);

  const completed = useMemo(() => new Set(progress.completed), [progress.completed]);
  const doneSteps = lesson
    ? lesson.steps.filter((step) => completed.has(stepKey(lesson.id, step.ply))).length
    : 0;
  const totalSteps = lesson?.steps.length ?? 0;
  const stepsComplete = Boolean(lesson) && doneSteps >= totalSteps;
  const lessonQuestions = useMemo(
    () => (lesson ? course.quizzes.filter((quiz) => quiz.lessonId === lesson.id) : []),
    [course.quizzes, lesson]
  );
  const correctLessonQuestions = lessonQuestions.filter(
    (quiz) => (progress.quiz[quiz.id]?.correct ?? 0) > 0
  ).length;
  const courseReviewQuizzes = useMemo(
    () =>
      lessonIndex === course.lessons.length - 1
        ? course.quizzes.filter((quiz) => !quiz.lessonId)
        : [],
    [course.lessons.length, course.quizzes, lessonIndex]
  );

  const token = useMemo(() => getCourseToken(course.id), [course.id]);
  const authorPrompt = useMemo(
    () =>
      token
        ? courseAuthorPrompt(
            window.location.origin,
            course.id,
            token,
            course.title,
            course.description
          )
        : null,
    [course.description, course.id, course.title, token]
  );

  useEffect(() => {
    let active = true;
    void api
      .getCourseProgress(course.id, learnerId)
      .then(({ progress: loaded }) => {
        if (active) mergeCourseProgress(loaded);
        return true;
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [course.id, learnerId]);

  // Resume the lesson and ply the learner last had open.
  useEffect(() => {
    if (!lessonId) return;
    saveResume(course.id, lessonId, ply);
  }, [course.id, lessonId, ply]);

  // Play the coach's reply automatically until the next prompt.
  useEffect(() => {
    if (!lesson || activeQuiz) return () => {};
    if (ply >= lesson.moves.length || stepByPly.has(ply + 1)) return () => {};
    const timer = window.setTimeout(() => {
      setPly((current) => Math.min(current + 1, lesson.moves.length));
    }, COACH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [activeQuiz, lesson, ply, stepByPly]);

  const submitStep = useCallback(
    async (step: Readonly<LessonStep>, move: Readonly<CourseMoveInput>): Promise<void> => {
      if (!lesson) return;
      clearPrompt();
      const result = await run(() =>
        api.attemptStep(course.id, lesson.id, {
          learnerId,
          ply: step.ply,
          move
        })
      );
      if (!result) return;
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
    },
    [clearPrompt, course.id, learnerId, lesson, run]
  );

  const submitQuiz = useCallback(
    async (
      quiz: Readonly<QuizItem>,
      answer: Readonly<CourseMoveInput>,
      chosen: string | null
    ): Promise<void> => {
      clearPrompt();
      // Show the played move on the board immediately, and do not let an old
      // result (or a historical green card) linger over the new attempt.
      const applied = quiz.kind === 'move' ? appliedMove(quiz.fen, answer) : null;
      if (applied) {
        setQuizPlay({ quizId: quiz.id, fen: applied.fen, lastMove: applied.lastMove });
      }
      setQuizResults((current) => clearQuizResult(current, quiz.id));
      const result = await run(() => api.answerQuiz(course.id, quiz.id, { learnerId, answer }));
      if (!result) {
        // The move was not graded: return the board to the question position so
        // the learner can try again.
        if (applied) setQuizPlay(null);
        return;
      }
      mergeCourseProgress(result.progress);
      setQuizResults((current) => ({
        ...current,
        [quiz.id]: {
          id: quiz.id,
          correct: result.correct,
          correctAnswer: result.correctAnswer,
          chosen,
          ...(applied ? { playedSan: applied.lastMove.san } : {}),
          ...(result.explanation ? { explanation: result.explanation } : {}),
          ...(result.feedback ? { feedback: result.feedback } : {})
        }
      }));
    },
    [clearPrompt, course.id, learnerId, run]
  );

  const handleMove = useCallback(
    (move: Readonly<MoveInput>): void => {
      if (busy) return;
      if (activeQuiz?.kind === 'move') {
        if (activeQuizPlay) return;
        void submitQuiz(activeQuiz, move, null);
        return;
      }
      if (tab === 'lessons' && currentStep) void submitStep(currentStep, move);
    },
    [activeQuiz, activeQuizPlay, busy, currentStep, submitQuiz, submitStep, tab]
  );

  /** A drop the board rejected (illegal or wrong side) must not leave stale feedback. */
  const handleIllegalMove = useCallback((): void => {
    setFeedback({
      kind: 'info',
      title: 'That move is not legal here.',
      detail: 'Try a different move from this position.'
    });
  }, []);

  const copyPrompt = useCallback((): void => {
    void copy(authorPrompt);
  }, [authorPrompt, copy]);

  const publish = useCallback((): void => {
    if (!token) return;
    void run(async () => {
      const { course: published } = await api.publishCourse(course.id, token);
      mergeCourse(published);
    });
  }, [course.id, run, token]);

  const remove = useCallback((): void => {
    if (!window.confirm('Delete this course for everyone?')) return;
    void run(async () => {
      await api.deleteCourse(course.id);
      removeCourse(course.id);
      clearResume(course.id);
      navigate('/classroom');
    });
  }, [course.id, run]);

  const selectLesson = useCallback((index: number): void => {
    setLessonIndex(index);
    setTab('lessons');
  }, []);

  const switchTab = useCallback(
    (next: 'lessons' | 'history'): void => {
      setTab(next);
      clearPrompt();
      setOrientation(lesson?.side ?? course.side);
      if (next !== 'lessons') {
        setActiveQuizId(null);
        setQuizPlay(null);
      }
    },
    [clearPrompt, course.side, lesson, setOrientation]
  );

  const promptCard = authorPrompt ? (
    <div className="rounded-lg border border-line bg-panel-2 p-3">
      <div className="flex items-center gap-2">
        <p className="text-xs font-bold uppercase tracking-wider">Author prompt</p>
        <CopyButton
          copied={copied}
          onClick={copyPrompt}
          className="btn btn-ghost ml-auto px-2 py-1 text-xs"
          iconClassName="h-3.5 w-3.5"
          copiedLabel="Copied"
        >
          Copy
        </CopyButton>
      </div>
      <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-muted">
        {authorPrompt}
      </pre>
    </div>
  ) : null;

  const quizCard = (quiz: Readonly<QuizItem>) => {
    const summary = progress.quiz[quiz.id];
    const isActive = activeQuiz?.id === quiz.id;
    let result: QuizResult | null = quizResults[quiz.id] ?? null;
    // Keep a green result for questions answered in an earlier session, but not
    // while a fresh attempt is in progress: that would look like the new move
    // had already been accepted.
    if (!result && !isActive && summary && summary.correct > 0) {
      result = {
        id: quiz.id,
        correct: true,
        correctAnswer: quiz.kind === 'move' ? (quiz.accepted[0] ?? '') : quiz.answerId,
        chosen: null,
        ...(quiz.explanation ? { explanation: quiz.explanation } : {})
      };
    }
    return (
      <QuizCard
        key={quiz.id}
        quiz={quiz}
        summary={summary}
        result={result}
        busy={busy}
        active={isActive}
        onStartMove={() => {
          setActiveQuizId(quiz.id);
          setQuizPlay(null);
          setQuizResults((current) => clearQuizResult(current, quiz.id));
          clearPrompt();
        }}
        onRetry={() => {
          setQuizPlay(null);
          setQuizResults((current) => clearQuizResult(current, quiz.id));
          setEpoch((value) => value + 1);
        }}
        onAnswer={(item, answer, chosen) => void submitQuiz(item, answer, chosen)}
      />
    );
  };

  return (
    <div className="mx-auto w-full max-w-375 px-3 pb-10 pt-3 sm:px-6">
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:items-start xl:grid-cols-[minmax(0,1fr)_480px]">
        <header className="order-1 min-w-0 lg:col-start-2 lg:row-start-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="min-w-0 flex-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              {displayCourseTitle(course)}
            </h1>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                className="btn btn-ghost px-2.5 py-1.5 text-sm"
                onClick={flip}
                title="Flip board"
              >
                Flip
              </button>
              <DeleteButton label="course" onClick={remove} disabled={busy} />
            </div>
          </div>

          <hr className="mt-3 border-line" />

          <ErrorBanner message={error} className="mt-3 px-3 py-2 text-sm" />

          {course.status === 'draft' && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100/90">
              <span className="font-semibold">Draft.</span>
              <span>
                {course.lessons.length === 0
                  ? 'Ask the authoring agent to add lessons.'
                  : 'Ask the authoring agent to publish when the lessons are ready.'}
              </span>
              {authorPrompt && (
                <CopyButton
                  copied={copied}
                  onClick={copyPrompt}
                  className="btn btn-secondary ml-auto px-2.5 py-1 text-xs"
                  iconClassName="h-3.5 w-3.5"
                  copiedLabel="Prompt copied"
                >
                  Copy agent prompt
                </CopyButton>
              )}
              {token && (
                <button
                  type="button"
                  className={`btn btn-primary px-2.5 py-1 text-xs ${authorPrompt ? '' : 'ml-auto'}`}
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
        </header>

        <section className="order-2 min-w-0 lg:col-start-1 lg:row-start-1 lg:row-span-2">
          <div className="mx-auto w-full max-w-5xl">
            <Board
              key={`${lessonId ?? 'none'}-${epoch}-${activeQuiz?.id ?? 'lesson'}`}
              position={boardFen}
              orientation={orientation}
              canMove={canMove}
              onMove={handleMove}
              onIllegalMove={handleIllegalMove}
              lastMove={boardLastMove}
              bestMove={hintArrow}
            />
          </div>
        </section>

        <aside className="order-3 flex min-h-0 flex-col gap-3 lg:col-start-2 lg:row-start-2">
          <div className="panel flex flex-col overflow-hidden lg:max-h-[calc(100dvh-11rem)]">
            <PanelTabs
              active={tab}
              onSelect={switchTab}
              size="sm"
              tabs={[
                { id: 'lessons', label: 'Lessons' },
                { id: 'history', label: 'History' }
              ]}
            />

            <div className="flex shrink-0 items-center gap-2 border-b border-line px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-base font-semibold">
                  {lesson?.title ?? 'No lesson yet'}
                </p>
                <p className="truncate text-sm text-muted">
                  {lesson
                    ? `${doneSteps}/${totalSteps} steps · ${lessonQuestions.length} ${
                        lessonQuestions.length === 1 ? 'question' : 'questions'
                      }`
                    : 'Waiting for the authoring agent'}
                </p>
              </div>
              <div className="ml-auto flex shrink-0 gap-1">
                {lesson && (
                  <span className="chip">
                    {doneSteps}/{totalSteps}
                  </span>
                )}
                {lessonQuestions.length > 0 && (
                  <span className="chip">
                    {correctLessonQuestions}/{lessonQuestions.length}
                  </span>
                )}
              </div>
            </div>

            {feedback && (
              <div
                className={`shrink-0 border-b px-3.5 py-2.5 text-sm leading-6 ${feedbackClass(feedback.kind)}`}
              >
                <p className="font-semibold">{feedback.title}</p>
                {feedback.detail && <p className="mt-0.5">{feedback.detail}</p>}
              </div>
            )}

            <div className="scroll-thin min-h-0 space-y-3.5 overflow-y-auto p-3.5 text-sm leading-6 text-muted">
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
                        <span className="mb-1 block text-xs font-bold uppercase tracking-wider">
                          Lesson
                        </span>
                        <select
                          className="input py-2 text-sm"
                          value={Math.min(lessonIndex, course.lessons.length - 1)}
                          onChange={(event) => {
                            selectLesson(Number(event.target.value));
                          }}
                        >
                          {course.lessons.map((entry, index) => (
                            <option key={entry.id} value={index}>
                              {index + 1}. {entry.title}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    {lesson.intro && <p className="leading-6">{lesson.intro}</p>}
                    {!isStandardStart(lesson.startFen) && (
                      <p className="text-xs">Custom start position</p>
                    )}

                    {course.status === 'draft' && promptCard}

                    {currentStep ? (
                      <div className="rounded-xl border border-accent/40 bg-accent/10 p-3">
                        <p className="text-xs font-bold uppercase tracking-wider text-accent-strong">
                          Ply {currentStep.ply}
                        </p>
                        <p className="mt-1 text-sm leading-6 text-ink">{currentStep.prompt}</p>
                        {hint && (
                          <p className="mt-2 text-xs leading-5 text-muted">
                            {currentStep.hint ??
                              (currentStep.expected[0]
                                ? `Try ${currentStep.expected[0]}.`
                                : 'No hint for this step.')}
                          </p>
                        )}
                      </div>
                    ) : ply < lesson.moves.length ? (
                      <div className="rounded-xl border border-line bg-panel-2 p-3 text-sm">
                        Coach is playing the mainline reply…
                      </div>
                    ) : (
                      <div className="rounded-xl border border-line bg-panel-2 p-3 text-sm">
                        Mainline complete. Replay the lesson or answer its questions below.
                      </div>
                    )}

                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider">Steps</p>
                      <ul className="mt-2 space-y-1">
                        {lesson.steps.map((step) => {
                          const done = completed.has(stepKey(lesson.id, step.ply));
                          return (
                            <li key={step.ply}>
                              <button
                                type="button"
                                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/10"
                                onClick={() => {
                                  setPly(Math.max(0, step.ply - 1));
                                  setActiveQuizId(null);
                                  setQuizPlay(null);
                                  clearPrompt();
                                }}
                              >
                                <span
                                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                    done
                                      ? 'bg-emerald-500/20 text-emerald-200'
                                      : 'bg-panel-2 text-muted'
                                  }`}
                                >
                                  {done ? <CheckIcon className="h-3.5 w-3.5" /> : step.ply}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-sm">
                                  {step.prompt}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {lesson.steps.length === 0 && (
                        <p className="mt-2 text-xs">
                          No prompts yet — this lesson only plays the mainline.
                        </p>
                      )}
                    </div>

                    {lessonQuestions.length > 0 &&
                      (stepsComplete ? (
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider">
                            Lesson questions
                          </p>
                          <div className="mt-2 space-y-2.5">
                            {lessonQuestions.map((quiz) => quizCard(quiz))}
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-line bg-panel-2 p-3">
                          <p className="font-semibold text-ink">Questions unlock after the steps</p>
                          <p className="mt-1 text-sm leading-6">
                            Complete {Math.max(0, totalSteps - doneSteps)} more step
                            {Math.max(0, totalSteps - doneSteps) === 1 ? '' : 's'} to answer{' '}
                            {lessonQuestions.length} question
                            {lessonQuestions.length === 1 ? '' : 's'} for this lesson.
                          </p>
                        </div>
                      ))}

                    {courseReviewQuizzes.length > 0 && (
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider">Course review</p>
                        <div className="mt-2 space-y-2.5">
                          {courseReviewQuizzes.map((quiz) => quizCard(quiz))}
                        </div>
                      </div>
                    )}
                  </>
                ) : null
              ) : (
                <HistoryTab lesson={lesson} course={course} />
              )}
            </div>
          </div>

          <div className="shrink-0 rounded-xl border border-line bg-panel p-2">
            {activeQuiz ? (
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm text-muted">
                  {activeQuiz.kind === 'move'
                    ? activeQuizPlay
                      ? `Your move: ${activeQuizPlay.lastMove.san}`
                      : `Play on the board: ${activeQuiz.prompt}`
                    : 'Choose an option in the question.'}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-1.5 text-sm"
                  onClick={() => {
                    setActiveQuizId(null);
                    setQuizPlay(null);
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
                  onClick={() => {
                    selectLesson(lessonIndex - 1);
                  }}
                  aria-label="Previous lesson"
                  title="Previous lesson"
                >
                  <SkipBackIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary flex-2 py-2 text-sm"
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
                    mainlineComplete
                      ? 'Replay this lesson from the start'
                      : 'Shows the move on the board.'
                  }
                >
                  {mainlineComplete ? 'Replay' : 'Hint'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary flex-1 py-2"
                  disabled={lessonIndex >= course.lessons.length - 1}
                  onClick={() => {
                    selectLesson(lessonIndex + 1);
                  }}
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
