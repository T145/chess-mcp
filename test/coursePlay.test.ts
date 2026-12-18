import { Chess } from 'chess.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ProgressStore } from '../src/courses/progress.js';
import { evaluateQuiz, evaluateStep } from '../src/courses/session.js';
import { CourseStore } from '../src/courses/store.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function fenAfter(moves: readonly string[]): string {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return chess.fen();
}

function introLesson() {
  return {
    id: 'intro',
    title: 'The Ruy Lopez',
    startFen: START,
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    steps: [
      { ply: 1, prompt: 'Claim the centre.', explanation: 'e4 opens lines.' },
      { ply: 3, prompt: 'Attack e5.', expected: ['Nf3'], explanation: 'Nf3 attacks e5.' }
    ],
    variations: [{ id: 'sym', title: 'Symmetrical', fromPly: 4, moves: ['Bb5', 'a6'] }]
  };
}

function moveQuiz() {
  return {
    kind: 'move',
    id: 'find-nf3',
    prompt: 'White to move: develop the knight.',
    fen: fenAfter(['e4', 'e5']),
    accepted: ['Nf3'],
    explanation: 'Nf3 attacks e5.',
    wrongFeedback: 'That move does not develop a piece or fight for e5.',
    lessonId: 'intro'
  };
}

function choiceQuiz() {
  return {
    kind: 'choice',
    id: 'bishop-square',
    prompt: 'Where does the bishop go?',
    options: [
      { id: 'b5', text: 'b5' },
      { id: 'c4', text: 'c4', feedback: 'c4 does not pin the knight.' }
    ],
    answerId: 'b5',
    explanation: 'Bb5 pins the knight.',
    lessonId: 'intro'
  };
}

function seededCourse() {
  const store = new CourseStore();
  const created = store.create({
    title: 'Ruy Lopez',
    side: 'white',
    authorKind: 'llm',
    authorName: 'Coach'
  });
  store.addLesson(created.course.id, created.token, introLesson());
  store.addQuiz(created.course.id, created.token, moveQuiz());
  store.addQuiz(created.course.id, created.token, choiceQuiz());
  return { store, id: created.course.id, token: created.token };
}

describe('course session grading', { tags: ['integration'] }, () => {
  it('accepts the expected move in SAN, UCI, or from/to form', () => {
    const { store, id } = seededCourse();
    const course = store.get(id);

    expect(evaluateStep(course, 'intro', 1, 'e4').accepted).toBe(true);
    expect(evaluateStep(course, 'intro', 1, 'e2e4').accepted).toBe(true);
    expect(evaluateStep(course, 'intro', 1, { from: 'e2', to: 'e4' }).accepted).toBe(true);

    const wrong = evaluateStep(course, 'intro', 3, 'd4');
    expect(wrong.accepted).toBe(false);
    expect(wrong.expected).toEqual(['Nf3']);
    expect(wrong.hint).toBeUndefined();
  });

  it('uses per-move feedback for the move the learner actually played', () => {
    const { store, id } = seededCourse();
    const course = store.get(id);
    const move = course.quizzes.find((quiz) => quiz.id === 'find-nf3');
    if (!move || move.kind !== 'move') throw new Error('missing move quiz');

    const perMove = {
      ...move,
      feedbackByMove: { Bb5: 'Bb5 develops, but it does not fight for e5 the way Nf3 does.' }
    };
    expect(evaluateQuiz(perMove, 'Bb5')).toMatchObject({
      correct: false,
      feedback: 'Bb5 develops, but it does not fight for e5 the way Nf3 does.'
    });
    // The lookup is by canonical SAN, so UCI input reaches the same entry.
    expect(evaluateQuiz(perMove, 'f1b5').feedback).toContain('does not fight for e5');
    // Moves without their own entry keep the quiz-level fallback.
    expect(evaluateQuiz(perMove, 'd4').feedback).toBe(
      'That move does not develop a piece or fight for e5.'
    );
  });

  it('rejects attempts on plies without a prompt', () => {
    const { store, id } = seededCourse();
    expect(() => evaluateStep(store.get(id), 'intro', 2, 'e5')).toThrow(/no prompt/iu);
  });

  it('grades move and choice quizzes', () => {
    const { store, id } = seededCourse();
    const course = store.get(id);
    const move = course.quizzes.find((quiz) => quiz.id === 'find-nf3');
    const choice = course.quizzes.find((quiz) => quiz.id === 'bishop-square');
    expect(move?.kind).toBe('move');
    expect(choice?.kind).toBe('choice');
    if (!move || !choice) throw new Error('missing fixtures');

    expect(evaluateQuiz(move, { from: 'g1', to: 'f3' }).correct).toBe(true);
    expect(evaluateQuiz(move, 'Bb5')).toMatchObject({
      correct: false,
      feedback: 'That move does not develop a piece or fight for e5.'
    });
    expect(evaluateQuiz(choice, 'b5')).toMatchObject({
      correct: true,
      explanation: 'Bb5 pins the knight.'
    });
    expect(evaluateQuiz(choice, 'b5').feedback).toBeUndefined();
    expect(evaluateQuiz(choice, 'c4')).toMatchObject({
      correct: false,
      feedback: 'c4 does not pin the knight.'
    });

    // A quiz-level fallback covers wrong options that have no feedback of their own.
    const fallback = {
      ...choice,
      options: [
        { id: 'b5', text: 'b5' },
        { id: 'c4', text: 'c4' }
      ],
      wrongFeedback: 'That square does not pressure the knight.'
    };
    expect(evaluateQuiz(fallback, 'c4').feedback).toBe('That square does not pressure the knight.');
    expect(() => evaluateQuiz(choice, 'nope')).toThrow(/not an option/iu);
  });
});

describe('ProgressStore', { tags: ['integration'] }, () => {
  it('records steps and quiz attempts idempotently and persists them', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-progress-'));
    const progress = new ProgressStore({ dataDir: dir });
    let reloaded: ProgressStore | null = null;
    try {
      let events = 0;
      progress.subscribe(() => {
        events += 1;
      });

      progress.recordStep('course1', 'learner-1', 'intro', 1);
      progress.recordStep('course1', 'learner-1', 'intro', 1);
      progress.recordQuiz('course1', 'learner-1', 'find-nf3', true);
      progress.recordQuiz('course1', 'learner-1', 'find-nf3', false);

      const current = progress.get('course1', 'learner-1');
      expect(current.completed).toEqual(['intro:1']);
      expect(current.quiz['find-nf3']).toEqual({ attempts: 2, correct: 1 });
      expect(events).toBe(4);

      reloaded = new ProgressStore({ dataDir: dir });
      expect(reloaded.get('course1', 'learner-1')).toEqual(current);
    } finally {
      reloaded?.dispose();
      progress.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates learner ids', () => {
    const progress = new ProgressStore();
    expect(() => progress.get('course1', 'not a learner!')).toThrow(/learnerId/u);
    expect(progress.get('course1', 'learner-1').completed).toEqual([]);
  });

  it('marks informational lessons as read idempotently', () => {
    const progress = new ProgressStore();
    progress.recordRead('course1', 'learner-1', 'origins');
    progress.recordRead('course1', 'learner-1', 'origins');
    expect(progress.get('course1', 'learner-1').read).toEqual(['origins']);
    expect(() => progress.recordRead('course1', 'learner-1', 'not a lesson!')).toThrow(/lessonId/u);
  });
});
