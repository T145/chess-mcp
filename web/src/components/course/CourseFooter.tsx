import type { Lesson, QuizItem } from '../../../../src/shared/course';
import { CheckIcon, SkipBackIcon, SkipForwardIcon } from '../Icons';

interface CourseFooterProps {
  /** The quiz being answered, if any. */
  readonly activeQuiz: QuizItem | null;
  /** SAN of the move played on the active move quiz, once graded. */
  readonly playedSan: string | null;
  readonly onCloseQuiz: () => void;
  readonly onShowContents: () => void;
  readonly lesson: Lesson | null;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly busy: boolean;
  readonly contentComplete: boolean;
  readonly mainlineComplete: boolean;
  readonly canHint: boolean;
  /** A practice lesson still has an unanswered question. */
  readonly canPractice: boolean;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  readonly onMarkRead: () => void;
  readonly onPractice: () => void;
  readonly onHint: () => void;
  readonly onReplay: () => void;
}

/** The action bar under the course panel: quiz controls or lesson navigation. */
export function CourseFooter({
  activeQuiz,
  playedSan,
  onCloseQuiz,
  onShowContents,
  lesson,
  canGoBack,
  canGoForward,
  busy,
  contentComplete,
  mainlineComplete,
  canHint,
  canPractice,
  onPrevious,
  onNext,
  onMarkRead,
  onPractice,
  onHint,
  onReplay
}: Readonly<CourseFooterProps>) {
  if (activeQuiz) {
    return (
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm text-muted">
          {activeQuiz.kind === 'move'
            ? playedSan
              ? `Your move: ${playedSan}`
              : `Play on the board: ${activeQuiz.prompt}`
            : 'Choose an option in the question.'}
        </span>
        <button
          type="button"
          className="btn btn-secondary px-3 py-1.5 text-sm"
          onClick={onCloseQuiz}
        >
          Close quiz
        </button>
      </div>
    );
  }

  if (!lesson) {
    return (
      <button
        type="button"
        className="btn btn-secondary w-full py-2 text-sm"
        onClick={onShowContents}
      >
        Table of contents
      </button>
    );
  }

  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        className="btn btn-secondary flex-1 py-2"
        disabled={!canGoBack}
        onClick={onPrevious}
        aria-label="Previous lesson"
        title="Previous lesson"
      >
        <SkipBackIcon className="h-4 w-4" />
      </button>
      {lesson.kind === 'informational' || lesson.kind === 'video' ? (
        <button
          type="button"
          className="btn btn-primary flex-2 py-2 text-sm"
          disabled={busy || contentComplete}
          onClick={onMarkRead}
          title={
            contentComplete
              ? 'This lesson is complete'
              : lesson.kind === 'video'
                ? 'Mark this video as watched'
                : 'Mark this reading as complete'
          }
        >
          {contentComplete ? (
            <>
              <CheckIcon className="h-4 w-4" />
              {lesson.kind === 'video' ? 'Watched' : 'Read'}
            </>
          ) : lesson.kind === 'video' ? (
            'Mark as watched'
          ) : (
            'Mark as read'
          )}
        </button>
      ) : lesson.kind === 'practice' ? (
        <button
          type="button"
          className="btn btn-primary flex-2 py-2 text-sm"
          disabled={busy || !canPractice}
          onClick={onPractice}
          title={canPractice ? 'Open the next question' : 'Every question is answered correctly'}
        >
          {canPractice ? (
            'Practice'
          ) : (
            <>
              <CheckIcon className="h-4 w-4" />
              Trained
            </>
          )}
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-secondary flex-2 py-2 text-sm"
          disabled={!mainlineComplete && (!canHint || busy)}
          onClick={mainlineComplete ? onReplay : onHint}
          title={
            mainlineComplete ? 'Replay this lesson from the start' : 'Shows the move on the board.'
          }
        >
          {mainlineComplete ? 'Replay' : 'Hint'}
        </button>
      )}
      <button
        type="button"
        className="btn btn-secondary flex-1 py-2"
        disabled={!canGoForward}
        onClick={onNext}
        aria-label="Next lesson"
        title={canGoForward ? 'Next lesson' : 'Finish this material to unlock the next lesson'}
      >
        <SkipForwardIcon className="h-4 w-4" />
      </button>
    </div>
  );
}
