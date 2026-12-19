import { Chess } from 'chess.js';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocket } from 'ws';
import { describe, expect, it } from 'vitest';

import { ProgressStore } from '../src/courses/progress.js';
import { CourseStore } from '../src/courses/store.js';
import { createApp } from '../src/server/app.js';
import { attachWebSocket, closeWebSocketServer } from '../src/server/ws.js';
import type {
  CourseListResponse,
  CourseProgressResponse,
  CreateCourseResponse,
  QuizAnswerResult,
  StepAttemptResult
} from '../src/shared/course.js';
import { GameStore } from '../src/store.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const OPENING = {
  eco: 'C60',
  name: 'Ruy Lopez',
  moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']
};

const CARO_KANN = {
  eco: 'B10',
  name: 'Caro-Kann Defense',
  moves: ['e4', 'c6']
};

function lesson() {
  return {
    id: 'intro',
    title: 'The Ruy Lopez',
    startFen: START,
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    steps: [
      { ply: 1, prompt: 'Claim the centre.', explanation: 'e4 opens lines.' },
      { ply: 3, prompt: 'Attack e5.', expected: ['Nf3'], explanation: 'Nf3 attacks e5.' }
    ]
  };
}

function quiz() {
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

function fenAfter(moves: readonly string[]): string {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return chess.fen();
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

interface TestServer {
  base: string;
  wsUrl: string;
  courses: CourseStore;
  progress: ProgressStore;
  close: () => Promise<void>;
}

async function startServer(): Promise<TestServer> {
  const gameStore = new GameStore();
  const courses = new CourseStore();
  const progress = new ProgressStore();
  const { app, mcpHandler, courseMcpHandler } = createApp(gameStore, {
    courses,
    courseProgress: progress
  });
  const server = createServer((req, res) => {
    app(req, res);
  });
  const wss = attachWebSocket(server, gameStore, { courses, courseProgress: progress });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
    courses,
    progress,
    close: async () => {
      await closeWebSocketServer(wss);
      await mcpHandler.close();
      await courseMcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  };
}

async function post<T>(
  base: string,
  path: string,
  body: unknown,
  cookie?: string
): Promise<{ status: number; body: T; headers: Headers }> {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: JSON.stringify(body)
  });
  return {
    status: response.status,
    body: (await response.json()) as T,
    headers: response.headers
  };
}

function nextMessage(
  socket: Readonly<WebSocket>,
  predicate: (message: Readonly<Record<string, unknown>>) => boolean,
  timeoutMs = 4_000
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off('message', onMessage);
      socket.off('close', onClose);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    const onMessage = (data: unknown): void => {
      try {
        const message = JSON.parse(String(data)) as Record<string, unknown>;
        if (predicate(message)) {
          cleanup();
          resolve(message);
        }
      } catch {
        // Ignore non-JSON frames.
      }
    };
    const onClose = (): void => {
      cleanup();
      reject(new Error('WebSocket closed'));
    };

    socket.on('message', onMessage);
    socket.on('close', onClose);
  });
}

async function openSocket(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  const snapshot = nextMessage(socket, (message) => message.type === 'snapshot');
  const courses = nextMessage(socket, (message) => message.type === 'courses');
  await once(socket, 'open');
  await Promise.all([snapshot, courses]);
  return socket;
}

describe('course HTTP API and WebSocket', { tags: ['integration'] }, () => {
  it('creates, plays, grades, publishes, and deletes a course', async () => {
    const server = await startServer();
    const socket = await openSocket(server.wsUrl);
    try {
      const created = await post<CreateCourseResponse>(server.base, '/api/courses', {
        name: 'Alice',
        side: 'white',
        opening: OPENING
      });
      expect(created.status).toBe(201);
      const courseId = created.body.course.id;
      expect(created.body.course.opening?.name).toBe('Ruy Lopez');
      expect(created.body.token).toMatch(/^[a-f0-9]+$/u);

      server.courses.addLesson(courseId, created.body.token, lesson());
      server.courses.addQuiz(courseId, created.body.token, quiz());
      server.courses.addQuiz(courseId, created.body.token, moveQuiz());

      const progressUpdate = nextMessage(socket, (message) => message.type === 'course-progress');

      const accepted = await post<StepAttemptResult>(
        server.base,
        `/api/courses/${courseId}/lessons/intro/attempt`,
        { learnerId: 'learner-1', ply: 1, move: 'e4' }
      );
      expect(accepted.status).toBe(200);
      expect(accepted.body.accepted).toBe(true);
      expect(accepted.body.playedSan).toBe('e4');
      expect(accepted.body.progress.completed).toEqual(['intro:1']);

      const message = await progressUpdate;
      expect(message.type).toBe('course-progress');

      const rejected = await post<StepAttemptResult>(
        server.base,
        `/api/courses/${courseId}/lessons/intro/attempt`,
        { learnerId: 'learner-1', ply: 3, move: 'd4' }
      );
      expect(rejected.body.accepted).toBe(false);
      expect(rejected.body.expected).toEqual(['Nf3']);
      expect(rejected.body.progress.completed).toEqual(['intro:1']);

      // The lesson's quiz unlocks once its steps are done.
      const lockedQuiz = await post<{ error: string }>(
        server.base,
        `/api/courses/${courseId}/quizzes/bishop-square/answer`,
        { learnerId: 'learner-1', answer: 'b5' }
      );
      expect(lockedQuiz.status).toBe(400);
      expect(lockedQuiz.body.error).toMatch(/unlocks once lesson/iu);

      const completed = await post<StepAttemptResult>(
        server.base,
        `/api/courses/${courseId}/lessons/intro/attempt`,
        { learnerId: 'learner-1', ply: 3, move: 'Nf3' }
      );
      expect(completed.body.accepted).toBe(true);
      expect(completed.body.progress.completed).toEqual(['intro:1', 'intro:3']);

      const wrongMove = await post<QuizAnswerResult>(
        server.base,
        `/api/courses/${courseId}/quizzes/find-nf3/answer`,
        { learnerId: 'learner-1', answer: { from: 'f1', to: 'b5' } }
      );
      expect(wrongMove.body.correct).toBe(false);
      expect(wrongMove.body.feedback).toBe('That move does not develop a piece or fight for e5.');

      const rightMove = await post<QuizAnswerResult>(
        server.base,
        `/api/courses/${courseId}/quizzes/find-nf3/answer`,
        { learnerId: 'learner-1', answer: { from: 'g1', to: 'f3' } }
      );
      expect(rightMove.body.correct).toBe(true);
      expect(rightMove.body.progress.quiz['find-nf3']).toEqual({ attempts: 2, correct: 1 });

      const wrongQuiz = await post<QuizAnswerResult>(
        server.base,
        `/api/courses/${courseId}/quizzes/bishop-square/answer`,
        { learnerId: 'learner-1', answer: 'c4' }
      );
      expect(wrongQuiz.body.correct).toBe(false);
      expect(wrongQuiz.body.correctAnswer).toBe('b5');
      expect(wrongQuiz.body.feedback).toBe('c4 does not pin the knight.');

      const rightQuiz = await post<QuizAnswerResult>(
        server.base,
        `/api/courses/${courseId}/quizzes/bishop-square/answer`,
        { learnerId: 'learner-1', answer: 'b5' }
      );
      expect(rightQuiz.body.correct).toBe(true);
      expect(rightQuiz.body.progress.quiz['bishop-square']).toEqual({ attempts: 2, correct: 1 });

      const progress = await fetch(
        `${server.base}/api/courses/${courseId}/progress?learnerId=learner-1`
      );
      const progressBody = (await progress.json()) as CourseProgressResponse;
      expect(progressBody.progress.completed).toEqual(['intro:1', 'intro:3']);

      const withProgress = await fetch(`${server.base}/api/courses?learnerId=learner-1`);
      const withProgressBody = (await withProgress.json()) as CourseListResponse;
      expect(withProgressBody.progress?.[courseId]?.quiz['bishop-square']).toEqual({
        attempts: 2,
        correct: 1
      });

      const published = await post<{ course: { status: string } }>(
        server.base,
        `/api/courses/${courseId}/publish`,
        { token: created.body.token }
      );
      expect(published.body.course.status).toBe('ready');

      const list = await fetch(`${server.base}/api/courses`);
      const listBody = (await list.json()) as CourseListResponse;
      expect(listBody.courses.map((course) => course.id)).toContain(courseId);

      const deleted = await fetch(`${server.base}/api/courses/${courseId}`, { method: 'DELETE' });
      expect(deleted.status).toBe(200);
      expect(server.courses.list()).toHaveLength(0);
      expect(server.progress.get(courseId, 'learner-1').completed).toEqual([]);
    } finally {
      socket.close();
      await server.close();
    }
  });

  it('stores course progress on the signed-in account', async () => {
    const server = await startServer();
    try {
      const signup = await post<{ profile: { id: string; username: string } }>(
        server.base,
        '/api/auth/signup',
        { username: 'alice', password: 'supersecret' }
      );
      expect(signup.status).toBe(201);
      const cookie = (signup.headers.get('set-cookie') ?? '').split(';')[0];
      expect(cookie).toContain('chess_mcp_session=');
      const profileId = signup.body.profile.id;

      const created = await post<CreateCourseResponse>(server.base, '/api/courses', {
        name: 'Alice',
        side: 'white',
        opening: OPENING
      });
      const courseId = created.body.course.id;
      server.courses.addLesson(courseId, created.body.token, lesson());

      // A signed-in browser still sends its local learner id, but the account
      // id takes precedence so progress follows the account.
      const attempt = await post<StepAttemptResult>(
        server.base,
        `/api/courses/${courseId}/lessons/intro/attempt`,
        { learnerId: 'browser-local', ply: 1, move: 'e4' },
        cookie
      );
      expect(attempt.body.accepted).toBe(true);
      expect(attempt.body.progress.learnerId).toBe(profileId);
      expect(attempt.body.progress.completed).toEqual(['intro:1']);

      // The same account on another browser reads its progress with no learner id.
      const accountProgress = await fetch(`${server.base}/api/courses/${courseId}/progress`, {
        headers: { Cookie: cookie }
      });
      const accountBody = (await accountProgress.json()) as CourseProgressResponse;
      expect(accountBody.progress.completed).toEqual(['intro:1']);

      const listed = await fetch(`${server.base}/api/courses`, {
        headers: { Cookie: cookie }
      });
      const listedBody = (await listed.json()) as CourseListResponse;
      expect(listedBody.progress?.[courseId]?.completed).toEqual(['intro:1']);

      // The browser-local id did not receive a copy of the account's progress.
      const anonymous = await fetch(
        `${server.base}/api/courses/${courseId}/progress?learnerId=browser-local`
      );
      const anonymousBody = (await anonymous.json()) as CourseProgressResponse;
      expect(anonymousBody.progress.completed).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it('locks lessons, chapter tests, and review quizzes until prerequisites are complete', async () => {
    const server = await startServer();
    try {
      const created = await post<CreateCourseResponse>(server.base, '/api/courses', {
        name: 'Alice',
        side: 'white'
      });
      const courseId = created.body.course.id;
      const token = created.body.token;

      server.courses.addChapter(courseId, token, { id: 'history', title: 'History' });
      server.courses.addChapter(courseId, token, { id: 'theory', title: 'Theory' });
      server.courses.addLesson(courseId, token, {
        id: 'origins',
        kind: 'informational',
        title: 'Origins',
        chapter: 'history',
        body: 'Named after Ruy Lopez de Segura.',
        citations: [{ title: 'Libro', url: 'https://example.com/libro' }]
      });
      server.courses.addLesson(courseId, token, { ...lesson(), id: 'intro', chapter: 'history' });
      server.courses.addLesson(courseId, token, { ...lesson(), id: 'second', chapter: 'theory' });
      server.courses.addQuiz(courseId, token, quiz());
      server.courses.addQuiz(courseId, token, {
        ...quiz(),
        id: 'history-test',
        lessonId: undefined
      });
      server.courses.addQuiz(courseId, token, {
        ...quiz(),
        id: 'course-review',
        lessonId: undefined
      });
      server.courses.updateChapter(courseId, token, {
        id: 'history',
        title: 'History',
        testQuizzes: ['history-test']
      });

      const attempt = (lessonId: string, ply: number, move: string) =>
        post<StepAttemptResult & { error?: string }>(
          server.base,
          `/api/courses/${courseId}/lessons/${lessonId}/attempt`,
          { learnerId: 'learner-1', ply, move }
        );
      const answer = (quizId: string) =>
        post<QuizAnswerResult & { error?: string }>(
          server.base,
          `/api/courses/${courseId}/quizzes/${quizId}/answer`,
          { learnerId: 'learner-1', answer: 'b5' }
        );
      const read = (lessonId: string) =>
        post<CourseProgressResponse & { error?: string }>(
          server.base,
          `/api/courses/${courseId}/lessons/${lessonId}/read`,
          { learnerId: 'learner-1' }
        );

      // The interactive lesson waits behind the reading in the same chapter.
      const early = await attempt('intro', 1, 'e4');
      expect(early.status).toBe(400);
      expect(early.body.error).toMatch(/locked/iu);
      const earlyRead = await read('intro');
      expect(earlyRead.status).toBe(400);
      expect(earlyRead.body.error).toMatch(/locked/iu);

      const readings = await read('origins');
      expect(readings.status).toBe(200);
      expect(readings.body.progress.read).toEqual(['origins']);
      // Marking as read is idempotent, and interactive lessons refuse it.
      expect((await read('origins')).body.progress.read).toEqual(['origins']);
      const wrongKind = await read('intro');
      expect(wrongKind.status).toBe(400);
      expect(wrongKind.body.error).toMatch(/interactive/iu);

      expect((await attempt('intro', 1, 'e4')).body.accepted).toBe(true);
      // The lesson's quiz waits for the second step.
      const earlyQuiz = await answer('bishop-square');
      expect(earlyQuiz.status).toBe(400);
      expect(earlyQuiz.body.error).toMatch(/unlocks once lesson/iu);
      expect((await attempt('intro', 3, 'Nf3')).body.accepted).toBe(true);

      // The chapter test waits for the lesson quiz, which completes the lesson.
      const lockedTest = await answer('history-test');
      expect(lockedTest.status).toBe(400);
      expect(lockedTest.body.error).toMatch(/until chapter "History" is complete/iu);
      expect((await answer('bishop-square')).body.correct).toBe(true);

      // The next chapter and the course review wait for the chapter test.
      const blockedNext = await attempt('second', 1, 'e4');
      expect(blockedNext.status).toBe(400);
      expect(blockedNext.body.error).toMatch(/locked/iu);
      const earlyReview = await answer('course-review');
      expect(earlyReview.status).toBe(400);
      expect(earlyReview.body.error).toMatch(/course is complete/iu);

      expect((await answer('history-test')).body.correct).toBe(true);
      expect((await attempt('second', 1, 'e4')).body.accepted).toBe(true);
    } finally {
      await server.close();
    }
  });

  it('validates course creation requests', async () => {
    const server = await startServer();
    try {
      const bad = await post<{ error: string }>(server.base, '/api/courses', {
        name: '',
        side: 'white'
      });
      expect(bad.status).toBe(400);

      const missing = await fetch(`${server.base}/api/courses/deadbeef`);
      expect(missing.status).toBe(400);
    } finally {
      await server.close();
    }
  });

  it('grades a practice lesson by its questions and a video by watching it', async () => {
    const server = await startServer();
    try {
      const created = await post<CreateCourseResponse>(server.base, '/api/courses', {
        name: 'Alice',
        side: 'white'
      });
      const courseId = created.body.course.id;
      const token = created.body.token;

      server.courses.addLesson(courseId, token, {
        id: 'drill',
        kind: 'practice',
        title: 'Find the pin'
      });
      server.courses.addLesson(courseId, token, {
        id: 'film',
        kind: 'video',
        title: 'Documentary',
        provider: 'youtube',
        url: 'https://youtu.be/dQw4w9WgXcQ',
        channel: 'Chess School'
      });
      server.courses.addQuiz(courseId, token, { ...quiz(), id: 'drill-q', lessonId: 'drill' });
      server.courses.addQuiz(courseId, token, { ...quiz(), id: 'film-q', lessonId: 'film' });

      // The practice set opens first and its question is answerable at once.
      const solved = await post<QuizAnswerResult & { error?: string }>(
        server.base,
        `/api/courses/${courseId}/quizzes/drill-q/answer`,
        { learnerId: 'learner-1', answer: 'b5' }
      );
      expect(solved.status).toBe(200);
      expect(solved.body.correct).toBe(true);

      // A practice set takes no board move and cannot be marked read.
      const readDrill = await post<{ error: string }>(
        server.base,
        `/api/courses/${courseId}/lessons/drill/read`,
        { learnerId: 'learner-1' }
      );
      expect(readDrill.status).toBe(400);
      expect(readDrill.body.error).toMatch(/practice set/iu);
      const attemptDrill = await post<{ error: string }>(
        server.base,
        `/api/courses/${courseId}/lessons/drill/attempt`,
        { learnerId: 'learner-1', ply: 1, move: 'e4' }
      );
      expect(attemptDrill.status).toBe(400);
      expect(attemptDrill.body.error).toMatch(/practice set/iu);

      // The video opens next; its question waits until the video is watched.
      const earlyFilmQuiz = await post<{ error: string }>(
        server.base,
        `/api/courses/${courseId}/quizzes/film-q/answer`,
        { learnerId: 'learner-1', answer: 'b5' }
      );
      expect(earlyFilmQuiz.status).toBe(400);
      expect(earlyFilmQuiz.body.error).toMatch(/unlocks once lesson/iu);

      const watched = await post<CourseProgressResponse>(
        server.base,
        `/api/courses/${courseId}/lessons/film/read`,
        { learnerId: 'learner-1' }
      );
      expect(watched.status).toBe(200);
      expect(watched.body.progress.read).toEqual(['film']);

      const filmQuiz = await post<QuizAnswerResult>(
        server.base,
        `/api/courses/${courseId}/quizzes/film-q/answer`,
        { learnerId: 'learner-1', answer: 'b5' }
      );
      expect(filmQuiz.body.correct).toBe(true);
    } finally {
      await server.close();
    }
  });

  it('defaults the learner colour to the opening perspective', async () => {
    const server = await startServer();
    try {
      const inferred = await post<CreateCourseResponse>(server.base, '/api/courses', {
        name: 'Alice',
        opening: CARO_KANN
      });
      expect(inferred.status).toBe(201);
      expect(inferred.body.course.side).toBe('black');

      const explicit = await post<CreateCourseResponse>(server.base, '/api/courses', {
        name: 'Alice',
        side: 'white',
        opening: CARO_KANN
      });
      expect(explicit.body.course.side).toBe('white');

      const freeForm = await post<CreateCourseResponse>(server.base, '/api/courses', {
        name: 'Alice'
      });
      expect(freeForm.body.course.side).toBe('white');
    } finally {
      await server.close();
    }
  });
});
