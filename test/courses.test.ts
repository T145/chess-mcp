import { Chess } from 'chess.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CourseStore } from '../src/courses/store.js';
import { courseWarnings, parseCourseSnapshot } from '../src/courses/validate.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function fenAfter(moves: readonly string[]): string {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return chess.fen();
}

function introLesson(id = 'intro') {
  return {
    id,
    title: 'The Ruy Lopez',
    intro: 'Put pressure on the knight that defends e5.',
    startFen: START,
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    steps: [
      { ply: 1, prompt: 'Claim the centre with the king pawn.', explanation: 'e4 opens lines.' },
      { ply: 3, prompt: 'Attack the e5 pawn.', expected: ['Nf3'] }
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
    id: 'which-square',
    prompt: 'Where does the bishop go in the Ruy Lopez?',
    options: [
      { id: 'b5', text: 'b5' },
      { id: 'c4', text: 'c4', feedback: 'c4 does not pin the knight.' }
    ],
    answerId: 'b5',
    explanation: 'Bb5 pins the knight against the king.',
    lessonId: 'intro'
  };
}

function newStore(): CourseStore {
  return new CourseStore();
}

describe('CourseStore', () => {
  it('creates, fills, and publishes a course with validated moves', () => {
    const store = newStore();
    const created = store.create({
      title: 'Ruy Lopez for White',
      side: 'white',
      authorKind: 'llm',
      authorName: 'Coach'
    });
    expect(created.course.status).toBe('draft');
    expect(created.token).toMatch(/^[a-f0-9]+$/u);

    const added = store.addLesson(created.course.id, created.token, introLesson());
    expect(added.lesson.moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']);
    // A step with no `expected` defaults to the mainline move.
    expect(added.lesson.steps[0]?.expected).toEqual(['e4']);

    store.addQuiz(created.course.id, created.token, moveQuiz());
    store.addQuiz(created.course.id, created.token, choiceQuiz());

    const published = store.publish(created.course.id, created.token);
    expect(published.status).toBe('ready');
    expect(published.lessons).toHaveLength(1);
    expect(published.quizzes).toHaveLength(2);
    const choice = published.quizzes.find((quiz) => quiz.id === 'which-square');
    if (!choice || choice.kind !== 'choice') throw new Error('missing choice quiz');
    expect(choice.options.find((option) => option.id === 'c4')?.feedback).toBe(
      'c4 does not pin the knight.'
    );

    const move = published.quizzes.find((quiz) => quiz.id === 'find-nf3');
    if (!move || move.kind !== 'move') throw new Error('missing move quiz');
    expect(move.wrongFeedback).toBe('That move does not develop a piece or fight for e5.');
    expect(store.list()).toHaveLength(1);
    expect(courseWarnings(published)).toEqual([]);
  });

  it('rejects illegal moves, duplicate ids, unknown lessons, and bad tokens', () => {
    const store = newStore();
    const created = store.create({
      title: 'Test course',
      side: 'white',
      authorKind: 'llm',
      authorName: 'Coach'
    });
    const id = created.course.id;
    const token = created.token;

    const badExpected = introLesson();
    badExpected.steps[0] = { ply: 1, prompt: 'Wrong', expected: ['e5'] };
    expect(() => store.addLesson(id, token, badExpected)).toThrow(/not legal/ui);

    const badMainline = introLesson('bad-mainline');
    badMainline.moves = ['e5'];
    expect(() => store.addLesson(id, token, badMainline)).toThrow(/not legal/ui);

    expect(() => store.addLesson(id, 'deadbeef', introLesson())).toThrow(/author token/ui);

    store.addLesson(id, token, introLesson());
    expect(() => store.addLesson(id, token, introLesson())).toThrow(/already exists/ui);

    const orphanQuiz = { ...choiceQuiz(), id: 'orphan', lessonId: 'missing' };
    expect(() => store.addQuiz(id, token, orphanQuiz)).toThrow(/unknown lesson/ui);

    expect(() => store.publish(id, token)).not.toThrow();
  });

  it('replaces a quiz in place and normalises per-move feedback keys', () => {
    const store = newStore();
    const created = store.create({
      title: 'Fix a question',
      side: 'white',
      authorKind: 'llm',
      authorName: 'Coach'
    });
    store.addLesson(created.course.id, created.token, introLesson());
    store.addQuiz(created.course.id, created.token, moveQuiz());

    const updated = store.updateQuiz(created.course.id, created.token, {
      ...moveQuiz(),
      wrongFeedback: 'Fallback for any other move.',
      feedbackByMove: { d4: 'd4 is reasonable, but Nf3 attacks e5 and develops.' }
    });
    const quiz = updated.course.quizzes.find((entry) => entry.id === 'find-nf3');
    if (!quiz || quiz.kind !== 'move') throw new Error('missing move quiz');
    // Keys are stored as canonical SAN, not as whatever the author typed.
    expect(quiz.feedbackByMove).toEqual({ d4: 'd4 is reasonable, but Nf3 attacks e5 and develops.' });
    expect(updated.course.quizzes).toHaveLength(1);

    expect(() =>
      store.updateQuiz(created.course.id, created.token, {
        ...moveQuiz(),
        feedbackByMove: { e5: 'Illegal here.' }
      })
    ).toThrow(/not legal/ui);
    expect(() =>
      store.updateQuiz(created.course.id, created.token, { ...moveQuiz(), id: 'missing' })
    ).toThrow(/does not exist/ui);
    expect(() => store.updateQuiz(created.course.id, 'deadbeef', moveQuiz())).toThrow(
      /author token/ui
    );
  });

  it('requires at least one lesson before publishing', () => {
    const store = newStore();
    const created = store.create({
      title: 'Empty',
      side: 'black',
      authorKind: 'llm',
      authorName: 'Coach'
    });
    expect(() => store.publish(created.course.id, created.token)).toThrow(/at least one lesson/ui);
  });

  it('persists courses and keeps the author token valid across restarts', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-courses-'));
    const first = new CourseStore({ dataDir: dir });
    let second: CourseStore | null = null;
    try {
      const created = first.create({
        title: 'Persisted',
        side: 'white',
        authorKind: 'llm',
        authorName: 'Coach'
      });
      first.addLesson(created.course.id, created.token, introLesson());

      second = new CourseStore({ dataDir: dir });
      expect(second.get(created.course.id).lessons).toHaveLength(1);

      // The same author token still works after reloading from SQLite.
      second.addLesson(created.course.id, created.token, introLesson('second'));
      expect(second.get(created.course.id).lessons).toHaveLength(2);
    } finally {
      second?.dispose();
      first.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ignores malformed snapshots', () => {
    expect(parseCourseSnapshot(null)).toBeNull();
    expect(parseCourseSnapshot({ version: 2 })).toBeNull();
    expect(parseCourseSnapshot({ version: 1, authorTokenHash: '', course: {} })).toBeNull();
  });
});
