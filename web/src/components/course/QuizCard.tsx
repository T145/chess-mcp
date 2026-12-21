import { useState } from 'react';

import type {
  ChoiceQuizOption,
  CourseMoveInput,
  QuizAttemptSummary,
  QuizItem
} from '../../../../src/shared/course';
import { shuffledOptions } from '../../lib/quizOrder';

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

/** A fresh draw for an unsolved question; a solved one keeps the authored order. */
function drawOrder(quiz: Readonly<QuizItem>, solved: boolean): DrawnOrder | null {
  return quiz.kind === 'choice' && !solved
    ? { source: quiz.options, order: shuffledOptions(quiz.options) }
    : null;
}

/** One quiz question: a move answered on the board or a multiple-choice card. */
export function QuizCard({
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
  // Options are shuffled once per viewing while the question is unsolved, so the
  // authored position never gives the answer away. The order is drawn at mount
  // (a new lesson, test, or page load) and held for the whole viewing: answering
  // here must not move the option the learner just clicked, and a solved question
  // shows the authored order the next time it is opened.
  const [drawn, setDrawn] = useState<DrawnOrder | null>(() => drawOrder(quiz, solved));
  const choiceOptions = quiz.kind === 'choice' ? quiz.options : null;
  if (drawn !== null && choiceOptions !== null && drawn.source !== choiceOptions) {
    // A live course edit replaced the options under the card: a new question.
    setDrawn(drawOrder(quiz, solved));
  }
  let options: readonly ChoiceQuizOption[] = [];
  if (quiz.kind === 'choice') {
    options = drawn !== null && (!solved || solvedHere) ? drawn.order : quiz.options;
  }

  const correctOption =
    quiz.kind === 'choice' && result
      ? quiz.options.find((option) => option.id === result.correctAnswer)
      : null;
  const answerText = correctOption?.text ?? result?.correctAnswer ?? '';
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
                className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${tone}`}
                disabled={busy}
                onClick={() => {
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
          {result.correct ? (
            result.explanation && <p className="mt-0.5">{result.explanation}</p>
          ) : (
            <>
              {result.feedback && <p className="mt-0.5">{result.feedback}</p>}
              <p className={result.feedback ? 'mt-0.5 text-rose-200/80' : 'mt-0.5'}>
                The answer is <span className="font-semibold">{answerText}</span>.
              </p>
              {!result.feedback && result.explanation && (
                <p className="mt-1 text-rose-200/80">{result.explanation}</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
