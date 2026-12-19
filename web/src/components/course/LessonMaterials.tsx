import type { ReactNode } from 'react';

import type { Lesson, QuizItem } from '../../../../src/shared/course';

interface LessonMaterialsProps {
  readonly kind: Lesson['kind'];
  readonly questions: readonly QuizItem[];
  readonly questionsComplete: boolean;
  readonly remainingSteps: number;
  readonly reviewQuizzes: readonly QuizItem[];
  readonly reviewLocked: boolean;
  readonly renderQuiz: (quiz: Readonly<QuizItem>) => ReactNode;
  /** Shown in place of the questions when a practice set has none yet. */
  readonly emptyNote?: ReactNode;
}

/** A lesson's attached questions and the course review, shown under its body. */
export function LessonMaterials({
  kind,
  questions,
  questionsComplete,
  remainingSteps,
  reviewQuizzes,
  reviewLocked,
  renderQuiz,
  emptyNote = null
}: Readonly<LessonMaterialsProps>) {
  const count = `${questions.length} question${questions.length === 1 ? '' : 's'}`;
  const watched = kind === 'informational' || kind === 'video';
  const noun = kind === 'video' ? 'video' : 'reading';
  const done = kind === 'video' ? 'watched' : 'read';

  let questionsBlock: ReactNode;
  if (questions.length === 0) {
    questionsBlock = emptyNote;
  } else if (questionsComplete) {
    questionsBlock = (
      <div>
        <p className="text-xs font-bold uppercase tracking-wider">Lesson questions</p>
        <div className="mt-2 space-y-2.5">{questions.map((quiz) => renderQuiz(quiz))}</div>
      </div>
    );
  } else {
    questionsBlock = (
      <div className="rounded-xl border border-line bg-panel-2 p-3">
        <p className="font-semibold text-ink">
          {watched ? `Questions unlock after the ${noun}` : 'Questions unlock after the steps'}
        </p>
        <p className="mt-1 text-sm leading-6">
          {watched
            ? `Mark this lesson as ${done} to answer its ${count}.`
            : `Complete ${remainingSteps} more step${remainingSteps === 1 ? '' : 's'} to ` +
              `answer ${count} for this lesson.`}
        </p>
      </div>
    );
  }

  let reviewBlock: ReactNode;
  if (reviewQuizzes.length === 0) {
    reviewBlock = null;
  } else if (reviewLocked) {
    reviewBlock = (
      <div className="rounded-xl border border-line bg-panel-2 p-3">
        <p className="font-semibold text-ink">Course review locked</p>
        <p className="mt-1 text-sm leading-6">
          Finish every chapter to answer the course review questions.
        </p>
      </div>
    );
  } else {
    reviewBlock = (
      <div>
        <p className="text-xs font-bold uppercase tracking-wider">Course review</p>
        <div className="mt-2 space-y-2.5">{reviewQuizzes.map((quiz) => renderQuiz(quiz))}</div>
      </div>
    );
  }

  return (
    <>
      {questionsBlock}
      {reviewBlock}
    </>
  );
}
