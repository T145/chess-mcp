import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CourseProgress, PublicCourse, QuizAnswerResult } from '../../src/shared/course';
import { CourseView } from '../src/components/CourseView';
import { saveResume } from '../src/lib/coursePlay';
import { getLearnerId } from '../src/lib/learner';

/**
 * The course page owns the quiz cycle: a move quiz opens from its card, the
 * board grades the move, and the quiz has to close on its own once the answer
 * is right. The live store, the API and the chessboard are all boundaries, so
 * all three are faked; the board is reduced to a button that plays one move.
 */
const COURSE_ID = 'course-1';
const QUIZ_ID = 'caro-e4';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const mocks = vi.hoisted(() => {
  /** Only the fields the course page reads from the live store. */
  const state: {
    courses: Record<string, PublicCourse>;
    progress: Record<string, CourseProgress>;
    coursesLoaded: boolean;
  } = { courses: {}, progress: {}, coursesLoaded: true };
  return {
    state,
    /** The move the board stub plays, so a test can answer right or wrong. */
    move: { from: 'e2', to: 'e4' },
    getCourseProgress: vi.fn<() => Promise<{ progress: CourseProgress }>>(),
    answerQuiz: vi.fn<(id: string, quizId: string, body: unknown) => Promise<QuizAnswerResult>>()
  };
});

vi.mock('../src/lib/live', () => ({
  useLive: () => mocks.state,
  mergeCourse: () => {},
  mergeCourseProgress: (merged: CourseProgress) => {
    mocks.state.progress = { ...mocks.state.progress, [merged.courseId]: merged };
  },
  removeCourse: () => {}
}));

vi.mock('../src/lib/api', () => ({
  api: {
    getCourseProgress: mocks.getCourseProgress,
    answerQuiz: mocks.answerQuiz
  }
}));

vi.mock('../src/components/Board', () => ({
  Board: ({
    canMove,
    onMove
  }: Readonly<{
    canMove: boolean;
    onMove: (move: Readonly<{ from: string; to: string }>) => void;
  }>) => (
    <button
      type="button"
      data-testid="board"
      disabled={!canMove}
      onClick={() => {
        onMove({ ...mocks.move });
      }}
    >
      Play a move
    </button>
  )
}));

function course(): PublicCourse {
  return {
    id: COURSE_ID,
    title: 'Caro-Kann Defence',
    side: 'black',
    opening: null,
    author: { kind: 'llm', name: 'Coach' },
    status: 'ready',
    chapters: [{ id: 'basics', title: 'Basics', testQuizzes: [] }],
    lessons: [{ id: 'drill', kind: 'practice', title: 'Opening drill', chapter: 'basics' }],
    quizzes: [
      {
        kind: 'move',
        id: QUIZ_ID,
        lessonId: 'drill',
        prompt: 'White opens. Find the move.',
        fen: START_FEN,
        accepted: ['e4'],
        explanation: 'e4 takes the centre.'
      }
    ],
    createdAt: 1,
    updatedAt: 1
  };
}

function progress(overrides: Readonly<Partial<CourseProgress>> = {}): CourseProgress {
  return {
    courseId: COURSE_ID,
    learnerId: getLearnerId(),
    completed: [],
    read: [],
    quiz: {},
    updatedAt: 1,
    ...overrides
  };
}

/** Open the practice lesson and start its move quiz. */
function openQuiz(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Answer on the board' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.state.courses = { [COURSE_ID]: course() };
  mocks.state.progress = {};
  mocks.move = { from: 'e2', to: 'e4' };
  mocks.getCourseProgress.mockImplementation(() =>
    Promise.resolve({ progress: mocks.state.progress[COURSE_ID] ?? progress() })
  );
  // The page reopens on the lesson it was left on instead of the overview.
  saveResume(COURSE_ID, 'drill', 0);
});

describe('answering a quiz question', { tags: ['component'] }, () => {
  it('closes the quiz as soon as the answer is correct', async () => {
    mocks.answerQuiz.mockResolvedValue({
      correct: true,
      correctAnswer: 'e4',
      explanation: 'e4 takes the centre.',
      progress: progress({ quiz: { [QUIZ_ID]: { attempts: 1, correct: 1 } } })
    });
    render(<CourseView courseId={COURSE_ID} account={null} />);

    openQuiz();
    expect(screen.getByRole('button', { name: 'Close quiz' })).toBeTruthy();

    fireEvent.click(screen.getByTestId('board'));

    // The verdict stays on the card, but the board and footer are the lesson's again.
    expect(await screen.findByText('Correct!')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close quiz' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Trained' })).toBeTruthy();
    expect(screen.getByText('e4 takes the centre.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Answer on the board' })).toBeTruthy();
  });

  it('keeps the quiz open after a wrong answer so the learner can retry', async () => {
    mocks.move = { from: 'd2', to: 'd4' };
    mocks.answerQuiz.mockResolvedValue({
      correct: false,
      correctAnswer: 'e4',
      feedback: 'd4 lets Black take the centre.',
      progress: progress({ quiz: { [QUIZ_ID]: { attempts: 1, correct: 0 } } })
    });
    render(<CourseView courseId={COURSE_ID} account={null} />);

    openQuiz();
    fireEvent.click(screen.getByTestId('board'));

    expect(await screen.findByText('Not quite.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close quiz' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try another move' })).toBeTruthy();
    expect(screen.getByText('d4 lets Black take the centre.')).toBeTruthy();
    // The correct move is not given away, so the learner can try again.
    expect(screen.queryByText(/The answer is/u)).toBeNull();
  });
});
