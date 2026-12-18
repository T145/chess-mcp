import type { ReactNode } from 'react';

import type { InteractiveLesson, LessonStep } from '../../../../src/shared/course';
import { isStandardStart } from '../../../../src/shared/openings';
import { stepKey } from '../../lib/coursePlay';
import { CheckIcon } from '../Icons';

interface InteractiveLessonBodyProps {
  readonly lesson: InteractiveLesson;
  readonly currentStep: LessonStep | null;
  readonly ply: number;
  readonly hint: boolean;
  readonly completed: ReadonlySet<string>;
  /** The author prompt, shown while the course is still a draft. */
  readonly draftPrompt: ReactNode;
  /** The questions that end the lesson. */
  readonly questions: ReactNode;
  /** The course review, shown under the final lesson. */
  readonly review: ReactNode;
  readonly onSelectStep: (ply: number) => void;
}

/** The board-practised half of a lesson: its prompt, steps list, and quizzes. */
export function InteractiveLessonBody({
  lesson,
  currentStep,
  ply,
  hint,
  completed,
  draftPrompt,
  questions,
  review,
  onSelectStep
}: Readonly<InteractiveLessonBodyProps>) {
  return (
    <>
      {lesson.intro && <p className="leading-6">{lesson.intro}</p>}
      {!isStandardStart(lesson.startFen) && <p className="text-xs">Custom start position</p>}
      {draftPrompt}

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
                    onSelectStep(step.ply);
                  }}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      done ? 'bg-emerald-500/20 text-emerald-200' : 'bg-panel-2 text-muted'
                    }`}
                  >
                    {done ? <CheckIcon className="h-3.5 w-3.5" /> : step.ply}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm">{step.prompt}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {lesson.steps.length === 0 && (
          <p className="mt-2 text-xs">No prompts yet — this lesson only plays the mainline.</p>
        )}
      </div>

      {questions}
      {review}
    </>
  );
}
