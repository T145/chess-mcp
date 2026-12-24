import { Chess } from 'chess.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CourseStore } from '../src/courses/store.js';
import { courseWarnings, normalizeLesson, parseCourseSnapshot } from '../src/courses/validate.js';
import type { Lesson } from '../src/shared/course.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Narrow a lesson in an assertion: these fixtures are always interactive. */
function interactive(lesson: Lesson | undefined): Extract<Lesson, { kind: 'interactive' }> {
  if (!lesson || lesson.kind !== 'interactive') throw new Error('expected an interactive lesson');
  return lesson;
}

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
    expect(interactive(added.lesson).moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']);
    // A step with no `expected` defaults to the mainline move.
    expect(interactive(added.lesson).steps[0]?.expected).toEqual(['e4']);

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
    expect(interactive(updated.course.lessons[0]).steps.map((step) => step.ply)).toEqual([1, 5]);
    // A step with no `expected` still defaults to the mainline move.
    expect(interactive(updated.course.lessons[0]).steps[0]?.expected).toEqual(['e4']);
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
    expect(interactive(stored).moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']);
    expect(interactive(stored).steps).toHaveLength(2);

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
    expect(interactive(lesson).steps[0]?.prompt).toBe('Claim the centre with the king pawn.');
  });

  it('accepts a famous-game mainline longer than 60 plies', () => {
    // Knight shuffles repeat legally, so they generate any length of line.
    const cycle = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
    const fullGame = Array.from({ length: 19 }, () => cycle).flat();
    expect(fullGame).toHaveLength(76);
    const lesson = normalizeLesson({
      id: 'famous',
      title: 'A famous game',
      startFen: START,
      moves: fullGame,
      steps: []
    });
    expect(interactive(lesson).moves).toHaveLength(76);

    const tooLong = Array.from({ length: 30 }, () => cycle).flat();
    expect(tooLong).toHaveLength(120);
    expect(() =>
      normalizeLesson({
        id: 'too-long',
        title: 'Too long',
        startFen: START,
        moves: [...tooLong, 'Nf3'],
        steps: []
      })
    ).toThrow(/between 0 and 120/u);
  });
});

function infoLesson(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    id: 'origins',
    kind: 'informational',
    title: 'Where the name comes from',
    chapter: 'history',
    body: 'Named after Ruy Lopez de Segura, who analysed it in 1561.',
    citations: [
      { title: 'Libro de la invencion liberal', url: 'https://example.com/libro', year: '1561' }
    ],
    ...overrides
  };
}

describe('chapters and informational lessons', { tags: ['unit'] }, () => {
  it('requires a body and at least one http(s) citation', () => {
    expect(() => normalizeLesson({ ...infoLesson(), citations: undefined })).toThrow(/citations/u);
    expect(() =>
      normalizeLesson({ ...infoLesson(), citations: [{ title: 'Book', url: 'ftp://example.com' }] })
    ).toThrow(/http/u);
    expect(() =>
      normalizeLesson({ ...infoLesson(), citations: [{ title: 'Book', url: 'nope' }] })
    ).toThrow(/http/u);
    expect(() => normalizeLesson({ ...infoLesson(), body: '   ' })).toThrow(/body/u);

    const lesson = normalizeLesson(infoLesson());
    if (lesson.kind !== 'informational') throw new Error('expected an informational lesson');
    expect(lesson.citations).toEqual([
      { title: 'Libro de la invencion liberal', url: 'https://example.com/libro', year: '1561' }
    ]);
  });

  it('normalizes a reading anchor line and rejects illegal moves', () => {
    const lesson = normalizeLesson({ ...infoLesson(), anchor: { moves: ['e4!', 'e5', 'Nf3'] } });
    if (lesson.kind !== 'informational') throw new Error('expected an informational lesson');
    expect(lesson.anchor).toEqual({ startFen: START, moves: ['e4', 'e5', 'Nf3'] });

    const middlegame = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    const fromFen = normalizeLesson({
      ...infoLesson(),
      anchor: { startFen: middlegame, moves: ['e4'] }
    });
    if (fromFen.kind !== 'informational') throw new Error('expected an informational lesson');
    expect(fromFen.anchor).toEqual({ startFen: middlegame, moves: ['e4'] });

    expect(() => normalizeLesson({ ...infoLesson(), anchor: { moves: ['e4', 'e4'] } })).toThrow(
      /lesson\.anchor/u
    );
    expect(() =>
      normalizeLesson({ ...infoLesson(), anchor: { startFen: 'nope', moves: ['e4'] } })
    ).toThrow(/FEN/u);
    expect(() => normalizeLesson({ ...infoLesson(), anchor: { moves: [] } })).toThrow(
      /lesson\.anchor/u
    );
  });

  it('normalizes practice and video lessons', () => {
    expect(
      normalizeLesson({ id: 'drill', kind: 'practice', title: 'Tactics drill', intro: 'Find it.' })
    ).toEqual({
      id: 'drill',
      kind: 'practice',
      title: 'Tactics drill',
      intro: 'Find it.'
    });

    expect(
      normalizeLesson({
        id: 'film',
        kind: 'video',
        title: 'Documentary',
        provider: 'youtube',
        url: 'https://youtu.be/dQw4w9WgXcQ?t=42',
        channel: 'Chess School'
      })
    ).toEqual({
      id: 'film',
      kind: 'video',
      title: 'Documentary',
      provider: 'youtube',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      channel: 'Chess School'
    });

    expect(
      normalizeLesson({
        id: 'stream',
        kind: 'video',
        title: 'Stream',
        provider: 'twitch',
        url: 'twitch.tv/Chessexplained'
      })
    ).toMatchObject({ url: 'https://www.twitch.tv/chessexplained' });

    expect(() =>
      normalizeLesson({
        id: 'bad',
        kind: 'video',
        title: 'Mismatch',
        provider: 'youtube',
        url: 'https://www.twitch.tv/chessexplained'
      })
    ).toThrow(/lesson\.url/u);
    expect(() =>
      normalizeLesson({
        id: 'bad',
        kind: 'video',
        title: 'Provider',
        provider: 'vimeo',
        url: 'https://vimeo.com/1'
      })
    ).toThrow(/provider/u);
    expect(() => normalizeLesson({ id: 'bad', kind: 'podcast', title: 'Unknown' })).toThrow(
      /lesson\.kind/u
    );
  });

  it('warns about a practice lesson with no questions until one is attached', () => {
    const store = new CourseStore();
    const created = store.create({
      title: 'Drill',
      side: 'white',
      authorKind: 'llm',
      authorName: 'Coach'
    });
    const id = created.course.id;
    store.addLesson(id, created.token, { id: 'drill', kind: 'practice', title: 'Tactics drill' });
    const warning = 'Practice lesson "Tactics drill" has no questions to train.';
    expect(courseWarnings(store.get(id))).toContain(warning);

    store.addQuiz(id, created.token, { ...choiceQuiz(), id: 'drill-q', lessonId: 'drill' });
    expect(courseWarnings(store.get(id))).not.toContain(warning);
  });

  it('warns about a video lesson with no channel attribution', () => {
    const store = new CourseStore();
    const created = store.create({
      title: 'Film',
      side: 'white',
      authorKind: 'llm',
      authorName: 'Coach'
    });
    const id = created.course.id;
    store.addLesson(id, created.token, {
      id: 'film',
      kind: 'video',
      title: 'Documentary',
      provider: 'youtube',
      url: 'https://youtu.be/dQw4w9WgXcQ'
    });
    const warning = 'Video lesson "Documentary" has no channel attribution.';
    expect(courseWarnings(store.get(id))).toContain(warning);

    store.updateLesson(id, created.token, {
      id: 'film',
      kind: 'video',
      title: 'Documentary',
      provider: 'youtube',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      channel: 'Chess School'
    });
    expect(courseWarnings(store.get(id))).not.toContain(warning);
  });

  it('warns when wrong-answer feedback gives the answer away', () => {
    const store = new CourseStore();
    const created = store.create({
      title: 'Drill',
      side: 'white',
      authorKind: 'llm',
      authorName: 'Coach'
    });
    const id = created.course.id;
    store.addLesson(id, created.token, { id: 'drill', kind: 'practice', title: 'Tactics drill' });

    store.addQuiz(id, created.token, {
      ...moveQuiz(),
      id: 'move-answer',
      lessonId: 'drill',
      wrongFeedback: 'The move to play is Nf3, developing with tempo.'
    });
    let warnings = courseWarnings(store.get(id));
    expect(warnings).toContain(
      'Quiz "move-answer" gives the answer away: the feedback for wrongFeedback names Nf3.'
    );

    store.updateQuiz(id, created.token, { ...moveQuiz(), id: 'move-answer', lessonId: 'drill' });
    warnings = courseWarnings(store.get(id));
    expect(warnings).toEqual([]);

    store.updateQuiz(id, created.token, {
      ...moveQuiz(),
      id: 'move-answer',
      lessonId: 'drill',
      feedbackByMove: { d4: 'd4 leaves the knight at home; play Nf3.' }
    });
    warnings = courseWarnings(store.get(id));
    expect(warnings).toContain(
      'Quiz "move-answer" gives the answer away: the feedback for move d4 names Nf3.'
    );

    store.addQuiz(id, created.token, {
      ...choiceQuiz(),
      id: 'choice-answer',
      lessonId: 'drill',
      options: [
        { id: 'b5', text: 'b5' },
        { id: 'c4', text: 'c4', feedback: 'c4 is not b5 and does not pin the knight.' }
      ]
    });
    warnings = courseWarnings(store.get(id));
    expect(warnings).toContain(
      'Quiz "choice-answer" gives the answer away: the feedback for option "c4" repeats the correct option.'
    );

    store.updateQuiz(id, created.token, {
      ...choiceQuiz(),
      id: 'choice-answer',
      lessonId: 'drill',
      wrongFeedback: 'Play b5 and the knight is pinned.'
    });
    warnings = courseWarnings(store.get(id));
    expect(warnings).toContain(
      'Quiz "choice-answer" gives the answer away: the feedback for wrongFeedback repeats the correct option.'
    );
  });

  it('validates chapters, lesson membership, and chapter tests', () => {
    const store = new CourseStore();
    const created = store.create({
      title: 'Ruy',
      side: 'white',
      opening: { eco: 'C60', name: 'Ruy Lopez', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] },
      authorKind: 'llm',
      authorName: 'Coach'
    });
    const id = created.course.id;
    const token = created.token;
    // An opening course starts with the empty history chapter.
    expect(created.course.chapters).toEqual([{ id: 'history', title: 'History', testQuizzes: [] }]);

    // A lesson cannot point at a chapter that has not been added yet.
    expect(() => store.addLesson(id, token, { ...introLesson(), chapter: 'tactics' })).toThrow(
      /Chapter not found/iu
    );

    store.addChapter(id, token, { id: 'tactics', title: 'Main lines' });
    expect(() => store.addChapter(id, token, { id: 'tactics', title: 'Again' })).toThrow(
      /already exists/iu
    );

    const added = store.addLesson(id, token, { ...introLesson(), chapter: 'history' });
    expect(added.lesson.chapter).toBe('history');
    expect(added.course.chapters.map((chapter) => chapter.id)).toEqual(['history', 'tactics']);

    // Tests name real quizzes that do not already end a lesson.
    expect(() =>
      store.updateChapter(id, token, { id: 'tactics', title: 'Main', testQuizzes: ['missing'] })
    ).toThrow(/unknown quiz/iu);
    store.addQuiz(id, token, moveQuiz());
    expect(() =>
      store.updateChapter(id, token, { id: 'tactics', title: 'Main', testQuizzes: ['find-nf3'] })
    ).toThrow(/ends lesson/iu);
    expect(() => store.updateChapter(id, token, { id: 'missing', title: 'Main' })).toThrow(
      /does not exist/iu
    );

    store.addQuiz(id, token, { ...choiceQuiz(), id: 'chapter-test-q', lessonId: undefined });
    const updated = store.updateChapter(id, token, {
      id: 'tactics',
      title: 'Main lines',
      testQuizzes: ['chapter-test-q']
    });
    // Replaced in place: the chapter keeps its position.
    expect(updated.chapter.testQuizzes).toEqual(['chapter-test-q']);
    expect(updated.course.chapters.map((chapter) => chapter.id)).toEqual(['history', 'tactics']);

    // A quiz belongs to one chapter test only.
    expect(() =>
      store.addChapter(id, token, { id: 'more', title: 'More', testQuizzes: ['chapter-test-q'] })
    ).toThrow(/already in the test/iu);
    // And a test never lists the same quiz twice.
    expect(() =>
      store.updateChapter(id, token, {
        id: 'tactics',
        title: 'Main lines',
        testQuizzes: ['chapter-test-q', 'chapter-test-q']
      })
    ).toThrow(/more than once/iu);
  });

  it('reads snapshots written before chapters and lesson kinds existed', () => {
    const snapshot = parseCourseSnapshot({
      version: 1,
      authorTokenHash: 'abc',
      course: {
        id: 'legacy01',
        title: 'Legacy',
        side: 'white',
        status: 'ready',
        author: { kind: 'llm', name: 'Coach' },
        opening: null,
        lessons: [introLesson()],
        quizzes: [],
        createdAt: 1,
        updatedAt: 1
      }
    });
    expect(snapshot?.course.chapters).toEqual([]);
    expect(snapshot?.course.lessons[0]?.kind).toBe('interactive');
  });
});
