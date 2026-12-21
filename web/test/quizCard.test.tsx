import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  ChoiceQuiz,
  CourseMoveInput,
  QuizAttemptSummary,
  QuizItem
} from '../../src/shared/course';
import { QuizCard, type QuizResult } from '../src/components/course/QuizCard';

/** The correct option is authored first, as an LLM usually writes it. */
const QUIZ: ChoiceQuiz = {
  kind: 'choice',
  id: 'caro-reply',
  prompt: 'How does Black answer 1. e4?',
  options: [
    { id: 'e5', text: '1... e5', feedback: 'Symmetrical, but not the Caro-Kann.' },
    { id: 'c6', text: '1... c6', feedback: 'c6 prepares ... d5 once White has committed.' },
    { id: 'd5', text: '1... d5', feedback: 'd5 gives White the centre too easily.' }
  ],
  answerId: 'c6',
  explanation: 'The Caro-Kann answers 1. e4 with 1... c6.'
};

const CORRECT: QuizResult = {
  id: QUIZ.id,
  correct: true,
  correctAnswer: 'c6',
  chosen: 'c6',
  explanation: QUIZ.explanation ?? ''
};

interface CardOptions {
  readonly summary?: QuizAttemptSummary;
  readonly result?: QuizResult | null;
  readonly onAnswer?: (
    quiz: Readonly<QuizItem>,
    answer: Readonly<CourseMoveInput>,
    chosen: string | null
  ) => void;
}

function card({ summary, result = null, onAnswer = () => {} }: Readonly<CardOptions> = {}) {
  return (
    <QuizCard
      quiz={QUIZ}
      summary={summary}
      result={result}
      busy={false}
      active={false}
      onStartMove={() => {}}
      onRetry={() => {}}
      onAnswer={onAnswer}
    />
  );
}

/** The option texts in the order the card shows them. */
function optionTexts(): (string | null)[] {
  return screen.getAllByRole('button').map((button) => button.textContent);
}

describe('the option order of a multiple-choice quiz', { tags: ['component'] }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shuffles an unsolved question instead of showing the authored order', () => {
    // 0.99 picks each slot from the back: d5, c6, e5.
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const onAnswer =
      vi.fn<
        (quiz: Readonly<QuizItem>, answer: Readonly<CourseMoveInput>, chosen: string | null) => void
      >();
    render(card({ onAnswer }));

    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);

    // Grading still uses the option id, whatever slot the option sits in.
    fireEvent.click(screen.getByRole('button', { name: '1... c6' }));
    expect(onAnswer).toHaveBeenCalledWith(QUIZ, 'c6', 'c6');
  });

  it('keeps the authored order once the question was answered correctly', () => {
    render(card({ summary: { attempts: 1, correct: 1 } }));

    expect(optionTexts()).toEqual(['1... e5', '1... c6', '1... d5']);
  });

  it('holds the drawn order while the viewing is answered', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const { rerender } = render(card());
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);

    // A different draw would move the options, but grading must not redraw them
    // under the learner who just clicked one.
    random.mockReturnValue(0.34);
    rerender(card({ result: CORRECT }));
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);

    rerender(card({ result: { ...CORRECT, correct: false, chosen: 'e5' } }));
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);
  });

  it('draws a new order on each viewing until the question is solved', () => {
    const random = vi.spyOn(Math, 'random');
    random.mockReturnValue(0.99);
    const first = render(card());
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);
    first.unmount();

    // Reopening the lesson draws again; 0.34 starts from the middle option.
    random.mockReturnValue(0.34);
    const second = render(card());
    expect(optionTexts()).toEqual(['1... c6', '1... e5', '1... d5']);
    second.unmount();

    random.mockReturnValue(0.99);
    render(card({ summary: { attempts: 1, correct: 1 } }));
    expect(optionTexts()).toEqual(['1... e5', '1... c6', '1... d5']);
  });

  it('shows the authored order once loaded progress says the question was solved', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const { rerender } = render(card());
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);

    // The progress request resolved after the card drew its shuffle.
    rerender(card({ summary: { attempts: 1, correct: 1 } }));
    expect(optionTexts()).toEqual(['1... e5', '1... c6', '1... d5']);
  });
});
