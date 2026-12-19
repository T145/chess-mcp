import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  Course,
  CourseMoveInput,
  Lesson,
  LessonStep,
  QuizItem
} from '../../../src/shared/course';
import {
  courseOutline,
  findOutlineLesson,
  lessonQuizzes,
  quizLocked
} from '../../../src/shared/courseAccess';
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
  resumeTarget,
  sanArrow,
  saveResume,
  START_FEN,
  stepKey
} from '../lib/coursePlay';
import { getLearnerId } from '../lib/learner';
import { mergeCourse, mergeCourseProgress, removeCourse, useLive } from '../lib/live';
import { navigate } from '../lib/router';
import type { SanAnchor } from '../lib/sanText';
import { useAsyncAction } from '../lib/useAsyncAction';
import { useBoardOrientation } from '../lib/useBoardOrientation';
import { useCopyToClipboard } from '../lib/useCopyToClipboard';
import { useFitSquare } from '../lib/useFitSquare';
import { Board } from './Board';
import { CopyButton } from './CopyButton';
import { DeleteButton } from './DeleteButton';
import { CourseFooter } from './course/CourseFooter';
import { CourseOverview } from './course/CourseOverview';
import { InfoLesson, type InfoMoveSelection } from './course/InfoLesson';
import { InteractiveLessonBody } from './course/InteractiveLessonBody';
import { QuizCard, type QuizResult } from './course/QuizCard';
import { ListIcon } from './Icons';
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

/** The lesson or chapter test the panel shows; the overview is a separate flag. */
type Selection =
  | { readonly kind: 'lesson'; readonly lessonId: string }
  | { readonly kind: 'test'; readonly chapterId: string };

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

function selectionKey(selection: Readonly<Selection>): string {
  return selection.kind === 'lesson'
    ? `lesson:${selection.lessonId}`
    : `test:${selection.chapterId}`;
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
  const outline = useMemo(() => courseOutline(course, progress), [course, progress]);

  // Resolved once at mount: the lesson (and ply) the learner last had open unless
  // the course has since locked it, otherwise the first lesson they can open.
  const [initial] = useState(() => {
    const target = resumeTarget(outline, loadResume(course.id));
    const lastLesson = findOutlineLesson(outline, target.lessonId)?.lesson ?? null;
    return { target, lastLesson };
  });

  const [selection, setSelection] = useState<Selection>(() => ({
    kind: 'lesson',
    lessonId: initial.target.lessonId
  }));
  const [showOverview, setShowOverview] = useState(initial.target.showOverview);
  const [ply, setPly] = useState(initial.target.ply);
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [quizPlay, setQuizPlay] = useState<QuizPlay | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [quizResults, setQuizResults] = useState<Record<string, QuizResult>>({});
  const [infoMove, setInfoMove] = useState<InfoMoveSelection | null>(null);
  const [hint, setHint] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const { busy, error, run } = useAsyncAction();
  const { copiedKey, copy } = useCopyToClipboard();
  const copied = copiedKey !== null;
  const { ref: boardSlotRef, size: boardSize } = useFitSquare();
  const { orientation, setOrientation, flip } = useBoardOrientation(
    initial.lastLesson?.kind === 'interactive'
      ? (initial.lastLesson.side ?? course.side)
      : course.side
  );

  const lesson: Lesson | null =
    selection.kind === 'lesson'
      ? (findOutlineLesson(outline, selection.lessonId)?.lesson ?? null)
      : null;
  const lessonEntry = lesson ? findOutlineLesson(outline, lesson.id) : undefined;
  const lessonLocked = lessonEntry?.status === 'locked';
  const lessonId = lesson?.id ?? null;
  const testChapter =
    selection.kind === 'test'
      ? outline.chapters.find((entry) => entry.id === selection.chapterId)
      : undefined;

  const key = selectionKey(selection);
  const [trackedKey, setTrackedKey] = useState(key);
  // Adjust state during render when the selected lesson or test changes, rather
  // than in an effect (the same pattern Board uses for a new FEN).
  if (trackedKey !== key) {
    setTrackedKey(key);
    setPly(0);
    setActiveQuizId(null);
    setQuizPlay(null);
    setInfoMove(null);
    setFeedback(null);
    setHint(false);
    setOrientation(lesson?.kind === 'interactive' ? (lesson.side ?? course.side) : course.side);
  }

  // The position an informational lesson or the overview shows behind the panel:
  // the end of the course's opening line, so the board matches the reading.
  const openingFen = useMemo(() => {
    const moves = course.opening?.moves ?? [];
    return positions(START_FEN, moves).at(-1) ?? START_FEN;
  }, [course.opening]);

  // Readings place their move numbers on the course's own line.
  const infoAnchor = useMemo<SanAnchor>(
    () => ({ startFen: START_FEN, moves: course.opening?.moves ?? [] }),
    [course.opening]
  );

  const fens = useMemo(
    () =>
      lesson?.kind === 'interactive' ? positions(lesson.startFen, lesson.moves) : [openingFen],
    [lesson, openingFen]
  );
  const stepByPly = useMemo(() => {
    const map = new Map<number, LessonStep>();
    if (lesson?.kind === 'interactive') {
      for (const step of lesson.steps) map.set(step.ply, step);
    }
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
  // A move clicked in a reading shows its own position until another is chosen.
  const readingFen = lesson?.kind === 'informational' ? (infoMove?.fen ?? null) : null;
  const boardFen =
    activeQuizPlay?.fen ?? quizFen ?? readingFen ?? fens[ply] ?? fens[0] ?? START_FEN;

  const boardLastMove = useMemo(() => {
    if (activeQuizPlay) return activeQuizPlay.lastMove;
    if (activeQuiz) return null;
    if (lesson?.kind === 'informational' && infoMove) return infoMove.lastMove;
    if (lesson?.kind === 'interactive') return moveRecord(lesson.startFen, lesson.moves, ply);
    const openingMoves = course.opening?.moves ?? [];
    return moveRecord(START_FEN, openingMoves, openingMoves.length);
  }, [activeQuiz, activeQuizPlay, course.opening, infoMove, lesson, ply]);

  const hintArrow = useMemo(() => {
    if (!hint || !currentStep) return null;
    const san = currentStep.expected[0];
    const fen = fens[ply];
    return san && fen ? sanArrow(fen, san) : null;
  }, [currentStep, fens, hint, ply]);

  const completed = useMemo(() => new Set(progress.completed), [progress.completed]);
  const readLessons = useMemo(() => new Set(progress.read), [progress.read]);
  const doneSteps =
    lesson?.kind === 'interactive'
      ? lesson.steps.filter((step) => completed.has(stepKey(lesson.id, step.ply))).length
      : 0;
  const totalSteps = lesson?.kind === 'interactive' ? lesson.steps.length : 0;
  const stepsComplete = lesson?.kind === 'interactive' && doneSteps >= totalSteps;
  const contentComplete = lesson
    ? lesson.kind === 'informational'
      ? readLessons.has(lesson.id)
      : stepsComplete
    : false;
  const mainlineComplete = lesson?.kind === 'interactive' && ply >= lesson.moves.length;

  const lessonQuestions = useMemo(
    () => (lesson ? lessonQuizzes(course, lesson.id) : []),
    [course, lesson]
  );
  const correctLessonQuestions = lessonQuestions.filter(
    (quiz) => (progress.quiz[quiz.id]?.correct ?? 0) > 0
  ).length;

  const lessonIndex =
    selection.kind === 'lesson'
      ? outline.lessons.findIndex((entry) => entry.lesson.id === selection.lessonId)
      : -1;
  const nextEntry = lessonIndex >= 0 ? outline.lessons[lessonIndex + 1] : undefined;
  const isLastLesson = lessonIndex >= 0 && lessonIndex === outline.lessons.length - 1;
  const courseReviewQuizzes = isLastLesson ? outline.review : [];

  const chapterTitle = lesson?.chapter
    ? course.chapters.find((chapter) => chapter.id === lesson.chapter)?.title
    : undefined;
  const panelSubtitle = showOverview
    ? 'Course overview'
    : selection.kind === 'test'
      ? `${testChapter?.title ?? 'Chapter'} test`
      : (chapterTitle ?? 'Lesson');

  const canMove =
    !busy &&
    !showOverview &&
    !lessonLocked &&
    (activeQuiz
      ? activeQuiz.kind === 'move' && !activeQuizPlay && !quizLocked(activeQuiz, progress, outline)
      : selection.kind === 'lesson' && Boolean(currentStep));

  /** Clear the current prompt's feedback and hint. */
  const clearPrompt = useCallback((): void => {
    setFeedback(null);
    setHint(false);
  }, []);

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
    if (!lesson || lesson.kind !== 'interactive' || activeQuiz || showOverview) return () => {};
    if (ply >= lesson.moves.length || stepByPly.has(ply + 1)) return () => {};
    const timer = window.setTimeout(() => {
      setPly((current) => Math.min(current + 1, lesson.moves.length));
    }, COACH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [activeQuiz, lesson, ply, showOverview, stepByPly]);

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

  /** Mark the open informational lesson as read, which completes it. */
  const markRead = useCallback((): void => {
    if (!lesson || lesson.kind !== 'informational') return;
    void run(async () => {
      const { progress: saved } = await api.readLesson(course.id, lesson.id, { learnerId });
      mergeCourseProgress(saved);
      return true;
    });
  }, [course.id, learnerId, lesson, run]);

  const handleMove = useCallback(
    (move: Readonly<MoveInput>): void => {
      if (busy || showOverview) return;
      if (activeQuiz?.kind === 'move') {
        if (activeQuizPlay) return;
        void submitQuiz(activeQuiz, move, null);
        return;
      }
      if (selection.kind === 'lesson' && currentStep) void submitStep(currentStep, move);
    },
    [
      activeQuiz,
      activeQuizPlay,
      busy,
      currentStep,
      selection.kind,
      showOverview,
      submitQuiz,
      submitStep
    ]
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

  const selectLesson = useCallback(
    (nextLessonId: string): void => {
      const entry = findOutlineLesson(outline, nextLessonId);
      if (!entry || entry.status === 'locked') return;
      setSelection({ kind: 'lesson', lessonId: nextLessonId });
      setShowOverview(false);
      clearPrompt();
    },
    [clearPrompt, outline]
  );

  const selectTest = useCallback(
    (chapterId: string): void => {
      const chapter = outline.chapters.find((entry) => entry.id === chapterId);
      if (!chapter || chapter.test.locked) return;
      setSelection({ kind: 'test', chapterId });
      setShowOverview(false);
      clearPrompt();
    },
    [clearPrompt, outline]
  );

  /** A move clicked in a reading takes over the board; clicking it again clears it. */
  const selectInfoMove = useCallback((next: InfoMoveSelection | null): void => {
    if (next) {
      setActiveQuizId(null);
      setQuizPlay(null);
    }
    setInfoMove(next);
  }, []);

  const toggleOverview = useCallback((): void => {
    if (!showOverview) {
      setActiveQuizId(null);
      setQuizPlay(null);
      clearPrompt();
    }
    setShowOverview(!showOverview);
  }, [clearPrompt, showOverview]);

  const stepLesson = useCallback(
    (delta: -1 | 1): void => {
      const target = outline.lessons[lessonIndex + delta];
      if (!target || target.status === 'locked') return;
      selectLesson(target.lesson.id);
    },
    [lessonIndex, outline.lessons, selectLesson]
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

  const remainingSteps = Math.max(0, totalSteps - doneSteps);
  const lessonQuestionsSection =
    lessonQuestions.length === 0 ? null : contentComplete ? (
      <div>
        <p className="text-xs font-bold uppercase tracking-wider">Lesson questions</p>
        <div className="mt-2 space-y-2.5">{lessonQuestions.map((quiz) => quizCard(quiz))}</div>
      </div>
    ) : (
      <div className="rounded-xl border border-line bg-panel-2 p-3">
        <p className="font-semibold text-ink">
          {lesson?.kind === 'informational'
            ? 'Questions unlock after the reading'
            : 'Questions unlock after the steps'}
        </p>
        <p className="mt-1 text-sm leading-6">
          {lesson?.kind === 'informational'
            ? `Mark this lesson as read to answer its ${lessonQuestions.length} question${
                lessonQuestions.length === 1 ? '' : 's'
              }.`
            : `Complete ${remainingSteps} more step${remainingSteps === 1 ? '' : 's'} to answer ` +
              `${lessonQuestions.length} question${lessonQuestions.length === 1 ? '' : 's'} ` +
              'for this lesson.'}
        </p>
      </div>
    );

  const reviewSection =
    courseReviewQuizzes.length === 0 ? null : outline.reviewLocked ? (
      <div className="rounded-xl border border-line bg-panel-2 p-3">
        <p className="font-semibold text-ink">Course review locked</p>
        <p className="mt-1 text-sm leading-6">
          Finish every chapter to answer the course review questions.
        </p>
      </div>
    ) : (
      <div>
        <p className="text-xs font-bold uppercase tracking-wider">Course review</p>
        <div className="mt-2 space-y-2.5">{courseReviewQuizzes.map((quiz) => quizCard(quiz))}</div>
      </div>
    );

  const bodyClass =
    'scroll-thin min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3.5 text-sm leading-6 text-muted';

  const infoBody =
    lesson?.kind === 'informational' ? (
      <>
        <InfoLesson
          lesson={lesson}
          anchor={infoAnchor}
          selectedIndex={infoMove?.index ?? null}
          onSelectMove={selectInfoMove}
        />
        {lessonQuestionsSection}
        {reviewSection}
      </>
    ) : null;

  const interactiveBody =
    lesson?.kind === 'interactive' ? (
      <InteractiveLessonBody
        lesson={lesson}
        currentStep={currentStep}
        ply={ply}
        hint={hint}
        completed={completed}
        draftPrompt={course.status === 'draft' ? promptCard : null}
        questions={lessonQuestionsSection}
        review={reviewSection}
        onSelectStep={(stepPly) => {
          setPly(Math.max(0, stepPly - 1));
          setActiveQuizId(null);
          setQuizPlay(null);
          clearPrompt();
        }}
      />
    ) : null;

  // `key` remounts the scroll container on every lesson or test change, so the
  // new material starts at the top instead of wherever the last one was left.
  const panelBody = (
    <div className={bodyClass} key={key}>
      {selection.kind === 'test' ? (
        testChapter && (
          <>
            <div className="rounded-xl border border-line bg-panel-2 p-3">
              <p className="text-xs font-bold uppercase tracking-wider text-ink">Chapter test</p>
              <p className="mt-1 text-sm leading-6">
                Answer every question correctly to unlock the next chapter.
              </p>
            </div>
            {testChapter.test.quizzes.map((quiz) => quizCard(quiz))}
          </>
        )
      ) : lesson === null ? (
        <div className="rounded-lg border border-line bg-panel-2 p-3">
          <p className="font-semibold text-ink">No lessons yet</p>
          <p className="mt-1">
            Give the author prompt to your MCP agent, then watch the lessons appear here.
          </p>
          {promptCard && <div className="mt-2">{promptCard}</div>}
        </div>
      ) : lessonLocked ? (
        <div className="rounded-xl border border-line bg-panel-2 p-3">
          <p className="font-semibold text-ink">This lesson is locked</p>
          <p className="mt-1">Finish the material before it to unlock it.</p>
        </div>
      ) : lesson.kind === 'informational' ? (
        infoBody
      ) : (
        interactiveBody
      )}
    </div>
  );

  const footer = (
    <CourseFooter
      activeQuiz={activeQuiz}
      playedSan={activeQuizPlay?.lastMove.san ?? null}
      onCloseQuiz={() => {
        setActiveQuizId(null);
        setQuizPlay(null);
        setFeedback(null);
      }}
      onShowContents={toggleOverview}
      lesson={lesson}
      canGoBack={lessonIndex > 0}
      canGoForward={nextEntry !== undefined && nextEntry.status !== 'locked'}
      busy={busy}
      contentComplete={contentComplete}
      mainlineComplete={mainlineComplete}
      canHint={Boolean(currentStep)}
      onPrevious={() => {
        stepLesson(-1);
      }}
      onNext={() => {
        stepLesson(1);
      }}
      onMarkRead={markRead}
      onHint={() => {
        setHint(true);
      }}
      onReplay={() => {
        setPly(0);
        setFeedback(null);
      }}
    />
  );

  const draftBanner =
    course.status === 'draft' ? (
      <div className="mx-3.5 mt-3 flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100/90">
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
    ) : null;

  const lessonHeader = lesson ? (
    <div className="flex shrink-0 items-center gap-2 border-b border-line px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{lesson.title}</p>
        <p className="truncate text-xs text-muted">
          {lessonLocked
            ? 'Locked'
            : lesson.kind === 'informational'
              ? `Reading · ${lesson.citations.length} source${
                  lesson.citations.length === 1 ? '' : 's'
                }`
              : `${doneSteps}/${totalSteps} steps`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <span className="chip">{lesson.kind === 'informational' ? 'Info' : 'Interactive'}</span>
        {lessonQuestions.length > 0 && (
          <span className="chip">
            {correctLessonQuestions}/{lessonQuestions.length}
          </span>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className="mx-auto flex h-full w-full max-w-375 flex-col px-3 pb-10 pt-3 sm:px-6 lg:pb-4">
      <div className="flex min-h-0 flex-1 flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_480px]">
        <section className="order-2 flex min-h-0 min-w-0 items-center justify-center lg:col-start-1 lg:row-start-1">
          <div
            ref={boardSlotRef}
            className="flex h-full w-full max-w-5xl items-center justify-center"
          >
            <div className="w-full" style={boardSize > 0 ? { width: boardSize } : undefined}>
              <Board
                key={`${key}-${epoch}-${activeQuiz?.id ?? 'lesson'}`}
                position={boardFen}
                orientation={orientation}
                canMove={canMove}
                onMove={handleMove}
                onIllegalMove={handleIllegalMove}
                lastMove={boardLastMove}
                bestMove={hintArrow}
              />
            </div>
          </div>
        </section>

        <aside className="order-1 flex min-h-0 flex-col gap-3 lg:col-start-2 lg:row-start-1">
          <div className="panel flex min-h-0 flex-col overflow-hidden lg:flex-1">
            <header className="flex shrink-0 items-start gap-2 border-b border-line px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-base font-semibold">{displayCourseTitle(course)}</h1>
                <p className="truncate text-xs text-muted">{panelSubtitle}</p>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  className={`btn btn-ghost px-2 py-1.5 ${showOverview ? 'text-accent-strong' : ''}`}
                  onClick={toggleOverview}
                  aria-pressed={showOverview}
                  aria-label="Table of contents"
                  title="Table of contents"
                >
                  <ListIcon className="h-4 w-4" />
                </button>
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
            </header>

            <ErrorBanner message={error} className="mx-3.5 mt-3 shrink-0 px-3 py-2 text-sm" />
            {draftBanner}

            {showOverview ? (
              <CourseOverview
                outline={outline}
                selectedLessonId={selection.kind === 'lesson' ? selection.lessonId : null}
                selectedChapterId={selection.kind === 'test' ? selection.chapterId : null}
                onSelectLesson={selectLesson}
                onSelectTest={selectTest}
                onClose={() => {
                  setShowOverview(false);
                }}
              />
            ) : (
              <>
                {lessonHeader}
                {feedback && (
                  <div
                    className={`shrink-0 border-b px-3.5 py-2.5 text-sm leading-6 ${feedbackClass(feedback.kind)}`}
                  >
                    <p className="font-semibold">{feedback.title}</p>
                    {feedback.detail && <p className="mt-0.5">{feedback.detail}</p>}
                  </div>
                )}
                {panelBody}
              </>
            )}
          </div>

          <div className="shrink-0 rounded-xl border border-line bg-panel p-2">{footer}</div>
        </aside>
      </div>
    </div>
  );
}
