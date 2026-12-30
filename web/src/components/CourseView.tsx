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
  lessonContentComplete,
  lessonQuizzes,
  quizLocked
} from '../../../src/shared/courseAccess';
import type { MoveInput, MoveRecord } from '../../../src/shared/protocol';
import type { StoredAccount } from '../lib/account';
import { api } from '../lib/api';
import type { BoardArrow } from '../lib/boardArrows';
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
import { AuthorPromptCard } from './course/AuthorPromptCard';
import { InfoLesson, type InfoMoveSelection } from './course/InfoLesson';
import { InteractiveLessonBody } from './course/InteractiveLessonBody';
import { LessonHeader } from './course/LessonHeader';
import { LessonMaterials } from './course/LessonMaterials';
import { QuizCard, type QuizResult } from './course/QuizCard';
import { VideoLessonBody } from './course/VideoLessonBody';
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

  // The line the board shows when no lesson position is active: the course's
  // opening from the standard start position.
  const courseLine = useMemo<SanAnchor>(
    () => ({ startFen: START_FEN, moves: course.opening?.moves ?? [] }),
    [course.opening]
  );
  const openingFen = useMemo(
    () => positions(courseLine.startFen, courseLine.moves).at(-1) ?? START_FEN,
    [courseLine]
  );

  // A reading replays its mentions against its own anchor when it has one
  // (e.g. a famous game); otherwise it follows the course opening.
  const infoAnchor = useMemo<SanAnchor>(
    () =>
      lesson?.kind === 'informational' && lesson.anchor
        ? { startFen: lesson.anchor.startFen, moves: lesson.anchor.moves }
        : courseLine,
    [courseLine, lesson]
  );
  const infoEndFen = useMemo(
    () => positions(infoAnchor.startFen, infoAnchor.moves).at(-1) ?? infoAnchor.startFen,
    [infoAnchor]
  );
  const fallbackFen = lesson?.kind === 'informational' ? infoEndFen : openingFen;

  const fens = useMemo(
    () =>
      lesson?.kind === 'interactive' ? positions(lesson.startFen, lesson.moves) : [fallbackFen],
    [lesson, fallbackFen]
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
  const infoMoveFen = lesson?.kind === 'informational' ? (infoMove?.fen ?? null) : null;
  const boardFen =
    activeQuizPlay?.fen ?? quizFen ?? infoMoveFen ?? fens[ply] ?? fens[0] ?? START_FEN;

  const boardLastMove = useMemo(() => {
    if (activeQuizPlay) return activeQuizPlay.lastMove;
    if (activeQuiz) return null;
    if (lesson?.kind === 'informational') {
      if (infoMove) return infoMove.lastMove;
      return moveRecord(infoAnchor.startFen, infoAnchor.moves, infoAnchor.moves.length);
    }
    if (lesson?.kind === 'interactive') return moveRecord(lesson.startFen, lesson.moves, ply);
    const openingMoves = course.opening?.moves ?? [];
    return moveRecord(START_FEN, openingMoves, openingMoves.length);
  }, [activeQuiz, activeQuizPlay, course.opening, infoAnchor, infoMove, lesson, ply]);

  const hintArrow = useMemo(() => {
    if (!hint || !currentStep) return null;
    const san = currentStep.expected[0];
    const fen = fens[ply];
    return san && fen ? sanArrow(fen, san) : null;
  }, [currentStep, fens, hint, ply]);

  const hintArrows: readonly BoardArrow[] = hintArrow
    ? [{ from: hintArrow.from, to: hintArrow.to, tone: 'best' }]
    : [];

  const completed = useMemo(() => new Set(progress.completed), [progress.completed]);
  const doneSteps =
    lesson?.kind === 'interactive'
      ? lesson.steps.filter((step) => completed.has(stepKey(lesson.id, step.ply))).length
      : 0;
  const totalSteps = lesson?.kind === 'interactive' ? lesson.steps.length : 0;
  const contentComplete = lesson ? lessonContentComplete(lesson, progress) : false;
  const mainlineComplete = lesson?.kind === 'interactive' && ply >= lesson.moves.length;

  const lessonQuestions = useMemo(
    () => (lesson ? lessonQuizzes(course, lesson.id) : []),
    [course, lesson]
  );
  const correctLessonQuestions = lessonQuestions.filter(
    (quiz) => (progress.quiz[quiz.id]?.correct ?? 0) > 0
  ).length;
  const nextPracticeQuiz =
    lesson?.kind === 'practice'
      ? (lessonQuestions.find((quiz) => (progress.quiz[quiz.id]?.correct ?? 0) === 0) ?? null)
      : null;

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

  /** Leave quiz mode: the board and footer go back to the lesson. */
  const closeQuiz = useCallback((): void => {
    setActiveQuizId(null);
    setQuizPlay(null);
    setFeedback(null);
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
      // A correct answer ends the quiz by itself, so the board is the learner's
      // again without a click on Close quiz; a wrong one stays open to retry.
      if (result.correct) closeQuiz();
    },
    [clearPrompt, closeQuiz, course.id, learnerId, run]
  );

  /** Mark the open reading or video as read/watched, which completes it. */
  const markRead = useCallback((): void => {
    if (!lesson || (lesson.kind !== 'informational' && lesson.kind !== 'video')) return;
    void run(async () => {
      const { progress: saved } = await api.readLesson(course.id, lesson.id, { learnerId });
      mergeCourseProgress(saved);
      return true;
    });
  }, [course.id, learnerId, lesson, run]);

  /** Open a practice lesson's next question: on the board, or scrolled into view. */
  const practiceNext = useCallback((): void => {
    if (!nextPracticeQuiz) return;
    if (nextPracticeQuiz.kind === 'move') {
      setActiveQuizId(nextPracticeQuiz.id);
      setQuizPlay(null);
      setQuizResults((current) => clearQuizResult(current, nextPracticeQuiz.id));
      clearPrompt();
      return;
    }
    document
      .querySelector(`#quiz-${nextPracticeQuiz.id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [clearPrompt, nextPracticeQuiz]);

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
    <AuthorPromptCard prompt={authorPrompt} copied={copied} onCopy={copyPrompt} />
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
        courseId={course.id}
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

  const materials = (
    <LessonMaterials
      kind={lesson?.kind ?? 'interactive'}
      questions={lessonQuestions}
      questionsComplete={contentComplete}
      remainingSteps={Math.max(0, totalSteps - doneSteps)}
      reviewQuizzes={courseReviewQuizzes}
      reviewLocked={outline.reviewLocked}
      renderQuiz={quizCard}
      emptyNote={
        lesson?.kind === 'practice' ? (
          <div className="rounded-xl border border-line bg-panel-2 p-3">
            <p className="font-semibold text-ink">No questions yet</p>
            <p className="mt-1">
              Add them with add_quiz and this lesson’s id; each becomes one step of the practice
              set.
            </p>
          </div>
        ) : null
      }
    />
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
        {materials}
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
        materials={materials}
        onSelectStep={(stepPly) => {
          setPly(Math.max(0, stepPly - 1));
          setActiveQuizId(null);
          setQuizPlay(null);
          clearPrompt();
        }}
      />
    ) : null;

  const practiceBody =
    lesson?.kind === 'practice' ? (
      <>
        {lesson.intro && <p className="leading-6">{lesson.intro}</p>}
        {materials}
      </>
    ) : null;

  const videoBody =
    lesson?.kind === 'video' ? (
      <>
        <VideoLessonBody lesson={lesson} />
        {materials}
      </>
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
      ) : lesson.kind === 'practice' ? (
        practiceBody
      ) : lesson.kind === 'video' ? (
        videoBody
      ) : (
        interactiveBody
      )}
    </div>
  );

  const footer = (
    <CourseFooter
      activeQuiz={activeQuiz}
      playedSan={activeQuizPlay?.lastMove.san ?? null}
      onCloseQuiz={closeQuiz}
      onShowContents={toggleOverview}
      lesson={lesson}
      canGoBack={lessonIndex > 0}
      canGoForward={nextEntry !== undefined && nextEntry.status !== 'locked'}
      busy={busy}
      contentComplete={contentComplete}
      mainlineComplete={mainlineComplete}
      canHint={Boolean(currentStep)}
      canPractice={nextPracticeQuiz !== null}
      onPrevious={() => {
        stepLesson(-1);
      }}
      onNext={() => {
        stepLesson(1);
      }}
      onMarkRead={markRead}
      onPractice={practiceNext}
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
    <LessonHeader
      lesson={lesson}
      locked={lessonLocked}
      doneSteps={doneSteps}
      totalSteps={totalSteps}
      correctQuestions={correctLessonQuestions}
      totalQuestions={lessonQuestions.length}
    />
  ) : null;

  return (
    <div className="mx-auto flex h-full w-full max-w-375 flex-col px-3 pb-3 pt-2 sm:px-6 lg:pb-4">
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-3 lg:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_480px]">
        <section className="flex min-h-0 min-w-0 items-center justify-center lg:col-start-1 lg:row-start-1">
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
                arrows={hintArrows}
              />
            </div>
          </div>
        </section>

        <aside className="flex min-h-0 max-h-[46dvh] flex-col gap-2 overflow-hidden lg:col-start-2 lg:row-start-1 lg:max-h-none lg:gap-3">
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
