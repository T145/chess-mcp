import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChoiceQuiz,
  CourseMoveInput,
  MoveQuiz,
  QuizAttemptSummary,
  QuizItem
} from '../../src/shared/course';
import { QuizCard, type QuizResult } from '../src/components/course/QuizCard';

const COURSE_ID = 'course-1';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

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

const MOVE_QUIZ: MoveQuiz = {
  kind: 'move',
  id: 'caro-e4',
  prompt: 'White opens. Find the move.',
  fen: START_FEN,
  accepted: ['e4'],
  explanation: 'e4 takes the centre.'
};

const CORRECT: QuizResult = {
  id: QUIZ.id,
  correct: true,
  correctAnswer: 'c6',
  chosen: 'c6',
  explanation: QUIZ.explanation ?? ''
};

const WRONG: QuizResult = {
  id: QUIZ.id,
  correct: false,
  correctAnswer: 'c6',
  chosen: 'e5',
  feedback: 'Symmetrical, but not the Caro-Kann.'
};

interface CardOptions {
  readonly quiz?: QuizItem;
  readonly summary?: QuizAttemptSummary;
  readonly result?: QuizResult | null;
  readonly onAnswer?: (
    quiz: Readonly<QuizItem>,
    answer: Readonly<CourseMoveInput>,
    chosen: string | null
  ) => void;
}

function card({
  quiz = QUIZ,
  summary,
  result = null,
  onAnswer = () => {}
}: Readonly<CardOptions> = {}) {
  return (
    <QuizCard
      courseId={COURSE_ID}
      quiz={quiz}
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

describe('a multiple-choice quiz card', { tags: ['component'] }, () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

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

    rerender(card({ result: WRONG }));
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);
  });

  it('keeps the drawn order when progress says solved before the result lands', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const { rerender } = render(card());
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);

    // The server records the answer and broadcasts that progress before the HTTP
    // reply resolves: the question already reads as solved while its result is
    // still on its way, and the options must not jump in between.
    fireEvent.click(screen.getByRole('button', { name: '1... c6' }));
    rerender(card({ summary: { attempts: 1, correct: 1 } }));
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);

    rerender(card({ summary: { attempts: 1, correct: 1 }, result: CORRECT }));
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);
  });

  it('draws a new order on each viewing before the question is attempted', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const first = render(card());
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);
    first.unmount();

    // Reopening the lesson draws again; 0.34 starts from the middle option.
    random.mockReturnValue(0.34);
    render(card());
    expect(optionTexts()).toEqual(['1... c6', '1... e5', '1... d5']);
  });

  it('keeps the order a wrong answer froze on later viewings', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const first = render(card());
    first.rerender(card({ result: WRONG }));
    first.unmount();

    // A fresh draw from 0.34 would be c6, e5, d5; the frozen order wins.
    random.mockReturnValue(0.34);
    render(card({ summary: { attempts: 1, correct: 0 } }));
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);
  });

  it('clears the frozen order once the question is answered correctly', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const first = render(card());
    first.rerender(card({ result: WRONG }));
    first.unmount();

    // Solving shows the authored order and forgets the frozen draw.
    const solved = render(card({ summary: { attempts: 2, correct: 1 } }));
    expect(optionTexts()).toEqual(['1... e5', '1... c6', '1... d5']);
    solved.unmount();

    random.mockReturnValue(0.34);
    render(card());
    expect(optionTexts()).toEqual(['1... c6', '1... e5', '1... d5']);
  });

  it('shows the authored order once loaded progress says the question was solved', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const { rerender } = render(card());
    expect(optionTexts()).toEqual(['1... d5', '1... c6', '1... e5']);

    // The progress request resolved after the card drew its shuffle.
    rerender(card({ summary: { attempts: 1, correct: 1 } }));
    expect(optionTexts()).toEqual(['1... e5', '1... c6', '1... d5']);
  });

  it('marks the option the learner picked and nothing else after a wrong answer', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    render(card({ result: WRONG }));

    const chosen = screen.getByRole('button', { name: '1... e5' });
    const correct = screen.getByRole('button', { name: '1... c6' });
    expect(chosen.className).toContain('bg-rose-500/10');
    expect(correct.className).not.toContain('bg-emerald-500/10');
    expect(correct.className).not.toContain('bg-rose-500/10');

    // Feedback, but never the answer or its explanation.
    expect(screen.getByText('Not quite.')).toBeTruthy();
    expect(screen.getByText(WRONG.feedback ?? '')).toBeTruthy();
    expect(screen.queryByText(/The answer is/u)).toBeNull();
    expect(screen.queryByText(QUIZ.explanation ?? '')).toBeNull();
  });

  it('marks and explains the correct option only after a correct answer', () => {
    render(card({ result: CORRECT }));

    const chosen = screen.getByRole('button', { name: '1... c6' });
    const other = screen.getByRole('button', { name: '1... e5' });
    expect(chosen.className).toContain('bg-emerald-500/10');
    expect(other.className).not.toContain('bg-emerald-500/10');
    expect(screen.getByText(QUIZ.explanation ?? '')).toBeTruthy();
    expect(screen.queryByText(/The answer is/u)).toBeNull();
  });

  it('does not reveal the move after a wrong move answer', () => {
    render(
      card({
        quiz: MOVE_QUIZ,
        result: {
          id: MOVE_QUIZ.id,
          correct: false,
          correctAnswer: 'e4',
          chosen: null,
          playedSan: 'd4',
          feedback: 'd4 lets Black take the centre.'
        }
      })
    );

    expect(screen.getByText('Not quite.')).toBeTruthy();
    expect(screen.getByText('d4 lets Black take the centre.')).toBeTruthy();
    expect(screen.queryByText(/The answer is/u)).toBeNull();
    expect(screen.queryByText('e4 takes the centre.')).toBeNull();
  });
});
