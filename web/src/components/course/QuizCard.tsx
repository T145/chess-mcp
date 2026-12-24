import { useEffect, useState } from 'react';

import type {
  ChoiceQuizOption,
  CourseMoveInput,
  QuizAttemptSummary,
  QuizItem
} from '../../../../src/shared/course';
import {
  clearSavedOrder,
  orderedOptions,
  saveOrder,
  savedOrder,
  shuffledOptions
} from '../../lib/quizOrder';

/** A graded quiz result kept in component state while the course page is open. */
export interface QuizResult {
  readonly id: string;
  readonly correct: boolean;
  readonly correctAnswer: string;
  readonly chosen: string | null;
  /** SAN of the move the learner actually played, for move quizzes. */
  readonly playedSan?: string;
  readonly explanation?: string;
  readonly feedback?: string;
}

interface QuizCardProps {
  readonly courseId: string;
  readonly quiz: QuizItem;
  readonly summary: QuizAttemptSummary | undefined;
  readonly result: QuizResult | null;
  readonly busy: boolean;
  readonly active: boolean;
  readonly onStartMove: () => void;
  readonly onRetry: () => void;
  readonly onAnswer: (
    quiz: Readonly<QuizItem>,
    answer: Readonly<CourseMoveInput>,
    chosen: string | null
  ) => void;
}

/** A shuffled option order drawn for one viewing of an unsolved question. */
interface DrawnOrder {
  /** The authored options the draw was made from; a new array is a new question. */
  readonly source: readonly ChoiceQuizOption[];
  readonly order: readonly ChoiceQuizOption[];
}

/**
 * The order an unsolved question shows: the order a wrong answer froze, or a
 * fresh shuffle. A solved question keeps the authored order.
 */
function drawOrder(courseId: string, quiz: Readonly<QuizItem>, solved: boolean): DrawnOrder | null {
  if (quiz.kind !== 'choice' || solved) return null;
  const remembered = savedOrder(courseId, quiz.id);
  const order =
    (remembered === null ? null : orderedOptions(quiz.options, remembered)) ??
    shuffledOptions(quiz.options);
  return { source: quiz.options, order };
}

/** One quiz question: a move answered on the board or a multiple-choice card. */
export function QuizCard({
  courseId,
  quiz,
  summary,
  result,
  busy,
  active,
  onStartMove,
  onRetry,
  onAnswer
}: QuizCardProps) {
  const solved = result?.correct === true || (summary?.correct ?? 0) > 0;
  /** Answered correctly in this viewing, so its options stay where they were. */
  const solvedHere = result?.correct === true && result.chosen !== null;
  const attempted = result?.correct === false || (summary?.attempts ?? 0) > 0;
  /**
   * The learner picked an option in this viewing. Remembering the click itself
   * matters because the server records the attempt and broadcasts that progress
   * before the HTTP reply resolves: for those frames the question already reads
   * as solved while its result is still on its way, and the card must not fall
   * back to the authored order in between.
   */
  const [answeredHere, setAnsweredHere] = useState(false);
  // An unattempted question shuffles on every viewing, so the authored position
  // never gives the answer away. A wrong answer freezes the order it had (for
  // this viewing and every retry after it), and a solved question clears the
  // memory and shows the authored order again.
  const [drawn, setDrawn] = useState<DrawnOrder | null>(() => drawOrder(courseId, quiz, solved));
  useEffect(() => {
    if (quiz.kind !== 'choice') return;
    if (solved) {
      clearSavedOrder(courseId, quiz.id);
    } else if (attempted && drawn !== null) {
      saveOrder(
        courseId,
        quiz.id,
        drawn.order.map((option) => option.id)
      );
    }
  }, [attempted, courseId, drawn, quiz, solved]);

  const choiceOptions = quiz.kind === 'choice' ? quiz.options : null;
  if (drawn !== null && choiceOptions !== null && drawn.source !== choiceOptions) {
    // A live course edit replaced the options under the card: a new question.
    setDrawn(drawOrder(courseId, quiz, solved));
    setAnsweredHere(false);
  }
  let options: readonly ChoiceQuizOption[] = [];
  if (quiz.kind === 'choice') {
    const stays = answeredHere || solvedHere;
    options = drawn !== null && (!solved || stays) ? drawn.order : quiz.options;
  }

  const playedSan = quiz.kind === 'move' ? (result?.playedSan ?? null) : null;

  return (
    <div id={`quiz-${quiz.id}`} className="rounded-xl border border-line bg-panel-2 p-3.5">
      <div className="flex items-center gap-2">
        <span className={`chip ${quiz.kind === 'move' ? 'chip-open' : 'chip-llm'}`}>
          {quiz.kind}
        </span>
        <span className="ml-auto text-xs text-muted">
          {summary ? `${summary.correct}/${summary.attempts} correct` : 'Not answered'}
        </span>
      </div>
      <p className="mt-2 text-sm leading-6 text-ink">{quiz.prompt}</p>

      {quiz.kind === 'move' ? (
        active ? (
          result ? (
            <button
              type="button"
              className="btn btn-secondary mt-3 w-full py-1.5 text-sm"
              disabled={busy}
              onClick={onRetry}
            >
              Try another move
            </button>
          ) : (
            <p className="mt-2 text-sm font-medium text-accent-strong">
              Play your answer on the board.
            </p>
          )
        ) : (
          <button
            type="button"
            className="btn btn-secondary mt-3 w-full py-1.5 text-sm"
            disabled={busy}
            onClick={onStartMove}
          >
            Answer on the board
          </button>
        )
      ) : (
        <div className="mt-3 grid gap-2">
          {options.map((option) => {
            // Only a correct answer marks the right option; a wrong one marks the
            // option the learner picked and says nothing about the answer.
            const state =
              result?.correct === true && option.id === result.correctAnswer
                ? 'correct'
                : result?.correct === false && option.id === result.chosen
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
                className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${tone}`}
                disabled={busy}
                onClick={() => {
                  setAnsweredHere(true);
                  onAnswer(quiz, option.id, option.id);
                }}
              >
                {option.text}
              </button>
            );
          })}
        </div>
      )}

      {result && (
        <div
          className={`mt-3 rounded-lg border px-3 py-2 text-sm leading-6 ${
            result.correct
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-100'
          }`}
        >
          <p className="font-semibold">{result.correct ? 'Correct!' : 'Not quite.'}</p>
          {playedSan && (
            <p className="mt-0.5">
              You played <span className="font-semibold">{playedSan}</span>.
            </p>
          )}
          {result.correct
            ? result.explanation && <p className="mt-0.5">{result.explanation}</p>
            : result.feedback && <p className="mt-0.5">{result.feedback}</p>}
        </div>
      )}
    </div>
  );
}
