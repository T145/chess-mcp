import { Chess } from 'chess.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CourseStore } from '../src/courses/store.js';
import { courseWarnings, normalizeLesson, parseCourseSnapshot } from '../src/courses/validate.js';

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

describe('CourseStore', { tags: ['integration'] }, () => {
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
    expect(() => store.addLesson(id, token, badExpected)).toThrow(/not legal/iu);

    const badMainline = introLesson('bad-mainline');
    badMainline.moves = ['e5'];
    expect(() => store.addLesson(id, token, badMainline)).toThrow(/not legal/iu);

    expect(() => store.addLesson(id, 'deadbeef', introLesson())).toThrow(/author token/iu);

    store.addLesson(id, token, introLesson());
    expect(() => store.addLesson(id, token, introLesson())).toThrow(/already exists/iu);

    const orphanQuiz = { ...choiceQuiz(), id: 'orphan', lessonId: 'missing' };
    expect(() => store.addQuiz(id, token, orphanQuiz)).toThrow(/unknown lesson/iu);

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
    expect(quiz.feedbackByMove).toEqual({
      d4: 'd4 is reasonable, but Nf3 attacks e5 and develops.'
    });
    expect(updated.course.quizzes).toHaveLength(1);

    expect(() =>
      store.updateQuiz(created.course.id, created.token, {
        ...moveQuiz(),
        feedbackByMove: { e5: 'Illegal here.' }
      })
    ).toThrow(/not legal/iu);
    expect(() =>
      store.updateQuiz(created.course.id, created.token, { ...moveQuiz(), id: 'missing' })
    ).toThrow(/does not exist/iu);
    expect(() => store.updateQuiz(created.course.id, 'deadbeef', moveQuiz())).toThrow(
      /author token/iu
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
    expect(() => store.publish(created.course.id, created.token)).toThrow(/at least one lesson/iu);
  });

  it('replaces a lesson in place and rejects a bad replacement', () => {
    const store = newStore();
    const created = store.create({
      title: 'Repair a lesson',
      side: 'white',
      authorKind: 'llm',
      authorName: 'Coach'
    });
    const id = created.course.id;
    const token = created.token;
    store.addLesson(id, token, introLesson());
    store.addLesson(id, token, { ...introLesson('second'), title: 'Second lesson' });
    store.addQuiz(id, token, moveQuiz());

    const updated = store.updateLesson(id, token, {
      ...introLesson(),
      title: 'The Ruy Lopez (corrected)',
      intro: 'Corrected introduction.',
      steps: [
        { ply: 1, prompt: 'Claim the centre.', explanation: 'e4 opens lines.' },
        { ply: 5, prompt: 'Pin the knight at last.', expected: ['Bb5'] }
      ]
    });

    // Replaced, not appended, and it keeps its position in the course.
    expect(updated.course.lessons).toHaveLength(2);
    expect(updated.course.lessons.map((lesson) => lesson.id)).toEqual(['intro', 'second']);
    expect(updated.course.lessons[0]?.title).toBe('The Ruy Lopez (corrected)');
    expect(updated.course.lessons[0]?.intro).toBe('Corrected introduction.');
    expect(updated.course.lessons[0]?.steps.map((step) => step.ply)).toEqual([1, 5]);
    // A step with no `expected` still defaults to the mainline move.
    expect(updated.course.lessons[0]?.steps[0]?.expected).toEqual(['e4']);
    // The quiz still points at a real lesson: updating in place does not orphan it.
    expect(updated.course.quizzes[0]?.lessonId).toBe('intro');
    expect(courseWarnings(updated.course)).toEqual([]);
    expect(store.list()).toHaveLength(1);

    // An unknown id is a create, not an update.
    expect(() => store.updateLesson(id, token, { ...introLesson(), id: 'missing' })).toThrow(
      /does not exist/iu
    );
    // A bad token cannot rewrite a lesson.
    expect(() => store.updateLesson(id, 'deadbeef', introLesson())).toThrow(/author token/iu);

    // A rejected replacement leaves the stored lesson untouched.
    const illegalMoves = { ...introLesson(), moves: ['e5'] };
    expect(() => store.updateLesson(id, token, illegalMoves)).toThrow(/not legal/iu);
    const illegalExpected = {
      ...introLesson(),
      steps: [{ ply: 1, prompt: 'Wrong', expected: ['e5'] }]
    };
    expect(() => store.updateLesson(id, token, illegalExpected)).toThrow(/not legal/iu);
    const duplicateVariations = {
      ...introLesson(),
      variations: [
        { id: 'same', title: 'One', fromPly: 0, moves: ['e4'] },
        { id: 'same', title: 'Two', fromPly: 0, moves: ['d4'] }
      ]
    };
    expect(() => store.updateLesson(id, token, duplicateVariations)).toThrow(/duplicate id/iu);
    // A step past the end of the mainline is rejected too.
    const plyTooFar = { ...introLesson(), steps: [{ ply: 6, prompt: 'Past the end.' }] };
    expect(() => store.updateLesson(id, token, plyTooFar)).toThrow(/ply/iu);

    const stored = store.get(id).lessons[0];
    expect(stored?.title).toBe('The Ruy Lopez (corrected)');
    expect(stored?.moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']);
    expect(stored?.steps).toHaveLength(2);

    // A published course can still be repaired, and it stays published.
    store.publish(id, token);
    const repaired = store.updateLesson(id, token, {
      ...introLesson(),
      title: 'The Ruy Lopez (published fix)'
    });
    expect(repaired.course.status).toBe('ready');
    expect(repaired.course.lessons[0]?.title).toBe('The Ruy Lopez (published fix)');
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
      first.updateLesson(created.course.id, created.token, {
        ...introLesson(),
        title: 'Persisted (revised)'
      });

      second = new CourseStore({ dataDir: dir });
      expect(second.get(created.course.id).lessons).toHaveLength(1);
      // The in-place lesson update was written through to SQLite.
      expect(second.get(created.course.id).lessons[0]?.title).toBe('Persisted (revised)');

      // The same author token still works after reloading from SQLite.
      second.addLesson(created.course.id, created.token, introLesson('second'));
      expect(second.get(created.course.id).lessons).toHaveLength(2);
      second.updateLesson(created.course.id, created.token, {
        ...introLesson(),
        title: 'Persisted (final)'
      });
      const reloaded = second.get(created.course.id);
      expect(reloaded.lessons.map((lesson) => lesson.title)).toEqual([
        'Persisted (final)',
        'The Ruy Lopez'
      ]);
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

describe('normalising authored text', { tags: ['unit'] }, () => {
  it('keeps the spaces between words', () => {
    // Control characters are stripped; ordinary text, spaces included, is not.
    const lesson = normalizeLesson(introLesson());

    expect(lesson.title).toBe('The Ruy Lopez');
    expect(lesson.steps[0]?.prompt).toBe('Claim the centre with the king pawn.');
  });
});
