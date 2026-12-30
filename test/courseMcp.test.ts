import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { createApp, type OpeningsRoutes } from '../src/server/app.js';
import type { PositionEngine } from '../src/courses/analysis.js';
import { CourseStore } from '../src/courses/store.js';
import type { WebReaderRoutes } from '../src/research/reader.js';
import { GameStore } from '../src/store.js';
import { textOf } from './mcpResult.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_NG5 = 'r1bqkbnr/pp1npppp/2p5/6N1/3P4/8/PPP2PPP/R1BQKBNR b KQkq - 2 5';

/** Deterministic engine: -0.39 (side to move) is +0.39 for White. */
const FAKE_ENGINE: PositionEngine = {
  status: () => ({
    phase: 'available',
    name: 'Fakefish',
    version: '1.0.0',
    path: '/fake/fish',
    managed: false,
    depth: 14,
    download: null,
    error: null
  }),
  waitForEngine: () =>
    Promise.resolve({
      engineName: 'Fakefish',
      alive: true,
      analyze: (_fen, options) =>
        Promise.resolve({
          bestMoveUci: 'g8f6',
          lines: [
            {
              multipv: 1,
              cp: -39,
              mate: null,
              pv: ['g8f6', 'g1f3', 'e7e6'],
              depth: options.depth,
              bound: false
            }
          ],
          depth: options.depth
        }),
      dispose: () => Promise.resolve()
    })
};

const OPENINGS: OpeningsRoutes = {
  statusInfo: () => ({ phase: 'ready', positions: 1, source: null, error: null }),
  bookText: () => null,
  etag: () => null,
  retry: () => {},
  catalog: () => [
    { eco: 'C60', name: 'Ruy Lopez', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] },
    { eco: 'B10', name: 'Caro-Kann Defense', moves: ['e4', 'c6'] },
    {
      eco: 'C50',
      name: 'Italian Game: Rousseau Gambit',
      moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'f5']
    }
  ]
};

/** A reader whose `cached` flag mirrors the refresh option, so passthrough is visible. */
const FAKE_READER: WebReaderRoutes = {
  read: (url, options) =>
    Promise.resolve({
      url: url.trim(),
      title: 'Ruy Lopez Origins',
      author: 'Ruy Lopez de Segura',
      site: null,
      published: '1561',
      markdown: '## The Spanish Opening\n\nNamed after the Spanish priest.',
      wordCount: 8,
      fetchedAt: 1_700_000_000_000,
      cached: options?.refresh !== true
    })
};

function courseIdFrom(text: string): string {
  const id = /Created course ([a-f0-9]{8})/u.exec(text)?.[1];
  if (!id) throw new Error(`No course id in: ${text}`);
  return id;
}

function tokenFrom(text: string): string {
  const token = /Author token: ([a-f0-9]+)/u.exec(text)?.[1];
  if (!token) throw new Error(`No author token in: ${text}`);
  return token;
}

function lessonInput(id = 'intro') {
  return {
    id,
    kind: 'interactive' as const,
    title: 'The Ruy Lopez',
    chapter: 'history',
    startFen: START,
    side: 'white',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    steps: [
      { ply: 1, prompt: 'Claim the centre.' },
      { ply: 3, prompt: 'Attack e5.', expected: ['Nf3'], explanation: 'Nf3 attacks e5.' }
    ]
  };
}

function infoLessonInput(id = 'origins') {
  return {
    id,
    kind: 'informational' as const,
    title: 'Where the name comes from',
    chapter: 'history',
    body: 'Named after the Spanish priest Ruy Lopez de Segura.',
    citations: [
      {
        title: 'Libro de la invencion liberal y arte del juego del axedrez',
        url: 'https://example.com/libro-1561',
        author: 'Ruy Lopez de Segura',
        year: '1561'
      }
    ]
  };
}

interface Harness {
  courses: CourseStore;
  game: Client;
  course: Client;
  close: () => Promise<void>;
}

async function connect(base: string, path: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${base}${path}`));
  const client = new Client(
    { name: 'vitest', version: '1.0.0' },
    { versionNegotiation: { mode: 'auto' } }
  );
  await client.connect(transport);
  return client;
}

async function setup(
  engine: PositionEngine | null = FAKE_ENGINE,
  research: WebReaderRoutes | null = null
): Promise<Harness> {
  const courses = new CourseStore();
  const { app, mcpHandler, courseMcpHandler } = createApp(new GameStore(), {
    courses,
    openings: OPENINGS,
    engine,
    research
  });
  const server = createServer((req, res) => {
    app(req, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const clients: Client[] = [];

  const game = await connect(base, '/mcp');
  const course = await connect(base, '/mcp/courses');
  clients.push(game, course);

  return {
    courses,
    game,
    course,
    close: async () => {
      await Promise.all(clients.map((client) => client.close()));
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

describe('course MCP endpoint', { tags: ['integration'] }, () => {
  it('sends each endpoint its own instructions', async () => {
    const harness = await setup();
    try {
      const game = harness.game.getInstructions();
      const course = harness.course.getInstructions();
      expect(game?.trim()).toBeTruthy();
      expect(course?.trim()).toBeTruthy();
      expect(game).not.toBe(course);
    } finally {
      await harness.close();
    }
  });

  it('publishes a tool list that is disjoint from the game endpoint', async () => {
    const harness = await setup();
    try {
      const gameTools = (await harness.game.listTools()).tools.map((tool) => tool.name);
      const courseTools = (await harness.course.listTools()).tools.map((tool) => tool.name);

      expect(gameTools).toContain('make_move');
      expect(gameTools).toContain('create_game');
      expect(gameTools).not.toContain('create_course');
      expect(gameTools).not.toContain('list_openings');
      expect(gameTools).not.toContain('add_chapter');
      // Web research is the one tool both endpoints share.
      expect(gameTools).toContain('read_url');

      expect(courseTools).toContain('create_course');
      expect(courseTools).toContain('read_url');
      expect(courseTools).toContain('add_chapter');
      expect(courseTools).toContain('update_chapter');
      expect(courseTools).toContain('add_lesson');
      expect(courseTools).toContain('update_lesson');
      expect(courseTools).toContain('add_quiz');
      expect(courseTools).toContain('update_quiz');
      expect(courseTools).toContain('analyze_position');
      expect(courseTools).not.toContain('make_move');
      expect(courseTools).not.toContain('wait_for_move');
      expect(courseTools).not.toContain('join_game');
      expect(gameTools).not.toContain('analyze_position');
    } finally {
      await harness.close();
    }
  });

  it('reads a web page for research on both endpoints and passes refresh through', async () => {
    const harness = await setup(FAKE_ENGINE, FAKE_READER);
    try {
      const fromGame = await harness.game.callTool({
        name: 'read_url',
        arguments: { url: 'https://example.com/ruy' }
      });
      expect(fromGame.isError).toBeFalsy();
      expect(textOf(fromGame)).toContain('Title: Ruy Lopez Origins');

      const cached = await harness.course.callTool({
        name: 'read_url',
        arguments: { url: 'https://example.com/ruy' }
      });
      const cachedText = textOf(cached);
      expect(cached.isError).toBeFalsy();
      expect(cachedText).toContain('Author: Ruy Lopez de Segura');
      expect(cachedText).toContain('Published: 1561');
      expect(cachedText).toContain('URL: https://example.com/ruy');
      expect(cachedText).toContain('Cached read.');
      expect(cachedText).toContain('## The Spanish Opening');
      expect(cachedText).not.toContain('Site:');

      const fresh = await harness.course.callTool({
        name: 'read_url',
        arguments: { url: 'https://example.com/ruy', refresh: true }
      });
      expect(textOf(fresh)).toContain('Fetched (8 words).');
    } finally {
      await harness.close();
    }
  });

  it('analyses a position read-only and reports SAN', async () => {
    const harness = await setup();
    try {
      const analysed = await harness.course.callTool({
        name: 'analyze_position',
        arguments: { fen: AFTER_NG5, depth: 16 }
      });
      const text = textOf(analysed);
      expect(analysed.isError).toBeFalsy();
      expect(text).toContain('Turn: Black to move');
      expect(text).toContain('Evaluation: +0.39 for White');
      expect(text).toContain('Best move: Ngf6 (g8f6)');
      expect(text).toContain('Line: 1... Ngf6 2. N1f3 e6');

      // A SAN continuation is applied before the search.
      const continued = await harness.course.callTool({
        name: 'analyze_position',
        arguments: { fen: AFTER_NG5, moves: ['Ngf6'] }
      });
      expect(continued.isError).toBeFalsy();

      const coordinate = await harness.course.callTool({
        name: 'analyze_position',
        arguments: { fen: AFTER_NG5, moves: ['g8f6'] }
      });
      expect(coordinate.isError).toBe(true);
      expect(textOf(coordinate)).toMatch(/algebraic/iu);

      const badFen = await harness.course.callTool({
        name: 'analyze_position',
        arguments: { fen: 'not-a-fen' }
      });
      expect(badFen.isError).toBe(true);
      expect(textOf(badFen)).toMatch(/valid FEN/iu);
    } finally {
      await harness.close();
    }
  });

  it('reports when no engine is configured', async () => {
    const harness = await setup(null);
    try {
      const analysed = await harness.course.callTool({
        name: 'analyze_position',
        arguments: { fen: AFTER_NG5 }
      });
      expect(analysed.isError).toBe(true);
      expect(textOf(analysed)).toMatch(/not enabled/iu);
    } finally {
      await harness.close();
    }
  });

  it('enforces algebraic notation on authored moves', async () => {
    const harness = await setup();
    try {
      const created = await harness.course.callTool({
        name: 'create_course',
        arguments: { side: 'white', name: 'Coach' }
      });
      const courseId = courseIdFrom(textOf(created));
      const token = tokenFrom(textOf(created));

      const coordinateLesson = await harness.course.callTool({
        name: 'add_lesson',
        arguments: {
          course_id: courseId,
          author_token: token,
          lesson: { ...lessonInput('coordinate'), chapter: undefined, moves: ['e2e4', 'e7e5'] }
        }
      });
      expect(coordinateLesson.isError).toBe(true);
      expect(textOf(coordinateLesson)).toMatch(/algebraic/iu);

      const coordinateQuiz = await harness.course.callTool({
        name: 'add_quiz',
        arguments: {
          course_id: courseId,
          author_token: token,
          quiz: {
            kind: 'move',
            id: 'coordinate-quiz',
            prompt: 'Play the king pawn.',
            fen: START,
            accepted: ['e2e4'],
            explanation: 'e4 claims the centre.'
          }
        }
      });
      expect(coordinateQuiz.isError).toBe(true);
      expect(textOf(coordinateQuiz)).toMatch(/algebraic/iu);

      // Annotation marks are not part of SAN: they are dropped, and the stored
      // line is the canonical movetext.
      const annotated = await harness.course.callTool({
        name: 'add_lesson',
        arguments: {
          course_id: courseId,
          author_token: token,
          lesson: {
            ...lessonInput('normalised'),
            chapter: undefined,
            moves: ['e4!', 'e5?!', 'Nf3']
          }
        }
      });
      expect(annotated.isError).toBeFalsy();
      const normalised = harness.courses
        .get(courseId)
        .lessons.find((lesson) => lesson.id === 'normalised');
      expect(normalised?.kind === 'interactive' ? normalised.moves : []).toEqual([
        'e4',
        'e5',
        'Nf3'
      ]);
    } finally {
      await harness.close();
    }
  });

  it('seeds a course from the opening catalog and authors lessons and quizzes', async () => {
    const harness = await setup();
    try {
      const openings = await harness.course.callTool({
        name: 'list_openings',
        arguments: { query: 'Ruy' }
      });
      expect(textOf(openings)).toContain('Ruy Lopez (C60)');

      const line = await harness.course.callTool({
        name: 'get_opening_line',
        arguments: { opening: 'C60' }
      });
      expect(textOf(line)).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5');

      const created = await harness.course.callTool({
        name: 'create_course',
        arguments: {
          opening: 'Ruy Lopez',
          side: 'white',
          name: 'Coach'
        }
      });
      const createdText = textOf(created);
      const courseId = courseIdFrom(createdText);
      const token = tokenFrom(createdText);
      expect(createdText).toContain('no game or board tools');
      expect(createdText).toContain('Starts with chapter: history');
      // An opening course begins with the seeded history chapter.
      expect(harness.courses.get(courseId).chapters).toEqual([
        { id: 'history', title: 'History', testQuizzes: [] }
      ]);

      const historyLesson = await harness.course.callTool({
        name: 'add_lesson',
        arguments: { course_id: courseId, author_token: token, lesson: infoLessonInput() }
      });
      expect(historyLesson.isError).toBeFalsy();
      expect(textOf(historyLesson)).toContain('1 citations');

      // An informational lesson without a source is refused.
      const uncited = await harness.course.callTool({
        name: 'add_lesson',
        arguments: {
          course_id: courseId,
          author_token: token,
          lesson: { ...infoLessonInput('uncited'), citations: [] }
        }
      });
      expect(uncited.isError).toBe(true);

      const chapter = await harness.course.callTool({
        name: 'add_chapter',
        arguments: {
          course_id: courseId,
          author_token: token,
          chapter: { id: 'theory', title: 'Main lines' }
        }
      });
      expect(textOf(chapter)).toContain('Added chapter theory');
      expect(harness.courses.get(courseId).chapters).toHaveLength(2);

      const lesson = await harness.course.callTool({
        name: 'add_lesson',
        arguments: {
          course_id: courseId,
          author_token: token,
          lesson: { ...lessonInput(), chapter: 'theory' }
        }
      });
      expect(lesson.isError).toBeFalsy();
      expect(textOf(lesson)).toContain('Added lesson intro');

      const revisedLesson = await harness.course.callTool({
        name: 'update_lesson',
        arguments: {
          course_id: courseId,
          author_token: token,
          lesson: {
            ...lessonInput(),
            chapter: 'theory',
            intro: 'Corrected in place.',
            steps: [
              { ply: 1, prompt: 'Claim the centre.', explanation: 'e4 opens lines.' },
              { ply: 5, prompt: 'Pin the knight.', expected: ['Bb5'] }
            ]
          }
        }
      });
      expect(revisedLesson.isError).toBeFalsy();
      expect(textOf(revisedLesson)).toContain('Updated lesson intro');
      // Replaced in place, not appended: the same two lessons, intro with new steps.
      const lessons = harness.courses.get(courseId).lessons;
      expect(lessons.map((entry) => entry.id)).toEqual(['origins', 'intro']);
      const intro = lessons.find((entry) => entry.id === 'intro');
      expect(intro?.kind === 'interactive' ? intro.steps.map((step) => step.ply) : []).toEqual([
        1, 5
      ]);

      // An id that was never added is a create, not an update.
      const unknownLesson = await harness.course.callTool({
        name: 'update_lesson',
        arguments: { course_id: courseId, author_token: token, lesson: lessonInput('missing') }
      });
      expect(unknownLesson.isError).toBe(true);
      expect(textOf(unknownLesson)).toMatch(/does not exist/iu);

      const quiz = await harness.course.callTool({
        name: 'add_quiz',
        arguments: {
          course_id: courseId,
          author_token: token,
          quiz: {
            kind: 'choice',
            id: 'bishop-square',
            prompt: 'Where does the bishop go?',
            options: [
              { id: 'b5', text: 'b5' },
              { id: 'c4', text: 'c4', feedback: 'c4 does not pin the knight.' }
            ],
            answerId: 'b5',
            explanation: 'Bb5 pressures the knight.',
            wrongFeedback: 'Look for a move that pins the knight.',
            lessonId: 'intro'
          }
        }
      });
      expect(quiz.isError).toBeFalsy();

      const updatedQuiz = await harness.course.callTool({
        name: 'add_quiz',
        arguments: {
          course_id: courseId,
          author_token: token,
          quiz: {
            kind: 'move',
            id: 'knight-or-bishop',
            prompt: 'White to move: which piece develops with a threat?',
            fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
            accepted: ['Nf3'],
            explanation: 'Nf3 attacks e5.',
            feedbackByMove: { Bb5: 'Bb5 has no target yet; the e5 pawn wants hitting now.' },
            lessonId: 'intro'
          }
        }
      });
      expect(textOf(updatedQuiz)).toContain('Added move quiz knight-or-bishop.');

      const revisedQuiz = await harness.course.callTool({
        name: 'update_quiz',
        arguments: {
          course_id: courseId,
          author_token: token,
          quiz: {
            kind: 'move',
            id: 'knight-or-bishop',
            prompt: 'White to move: which piece develops with a threat?',
            fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
            accepted: ['Nf3'],
            explanation: 'Nf3 attacks e5 and frees the bishop.',
            wrongFeedback: 'Look for the move that attacks e5.',
            feedbackByMove: { Bb5: 'Bb5 has no target yet; the e5 pawn wants hitting now.' }
          }
        }
      });
      expect(textOf(revisedQuiz)).toContain('Updated move quiz knight-or-bishop.');
      expect(harness.courses.get(courseId).quizzes).toHaveLength(2);

      // Chapter tests are quizzes without a lessonId, attached by update_chapter.
      const testQuizzes = await Promise.all(
        ['history-test-q', 'theory-test-q'].map((id) =>
          harness.course.callTool({
            name: 'add_quiz',
            arguments: {
              course_id: courseId,
              author_token: token,
              quiz: {
                kind: 'choice',
                id,
                prompt: `Question ${id}`,
                options: [
                  { id: 'a', text: 'First' },
                  { id: 'b', text: 'Second' }
                ],
                answerId: 'a',
                explanation: 'The first option is right.'
              }
            }
          })
        )
      );
      expect(testQuizzes.every((result) => result.isError !== true)).toBe(true);

      const historyTest = await harness.course.callTool({
        name: 'update_chapter',
        arguments: {
          course_id: courseId,
          author_token: token,
          chapter: { id: 'history', title: 'History', testQuizzes: ['history-test-q'] }
        }
      });
      expect(textOf(historyTest)).toContain('Updated chapter history');
      const theoryTest = await harness.course.callTool({
        name: 'update_chapter',
        arguments: {
          course_id: courseId,
          author_token: token,
          chapter: { id: 'theory', title: 'Main lines', testQuizzes: ['theory-test-q'] }
        }
      });
      expect(textOf(theoryTest)).toContain('Updated chapter theory');

      const validation = await harness.course.callTool({
        name: 'validate_course',
        arguments: { course_id: courseId }
      });
      expect(textOf(validation)).toContain('No warnings');

      const published = await harness.course.callTool({
        name: 'publish_course',
        arguments: { course_id: courseId, author_token: token }
      });
      expect(textOf(published)).toContain('Course published.');
      expect(harness.courses.get(courseId).status).toBe('ready');

      const fetched = await harness.course.callTool({
        name: 'get_course',
        arguments: { course_id: courseId }
      });
      expect(textOf(fetched)).toContain('The Ruy Lopez');
      expect(textOf(fetched)).toContain('Corrected in place.');
      expect(textOf(fetched)).toContain('Where the name comes from');
      expect(textOf(fetched)).toContain('Named after the Spanish priest');
      expect(textOf(fetched)).toContain('c4 does not pin the knight.');
      expect(textOf(fetched)).toContain('Look for a move that pins the knight.');
      expect(textOf(fetched)).toContain('Chapters (2):');
      expect(textOf(fetched)).toContain('JSON:');
    } finally {
      await harness.close();
    }
  });

  it('authors practice and video lessons and anchored readings', async () => {
    const harness = await setup();
    try {
      const created = await harness.course.callTool({
        name: 'create_course',
        arguments: { opening: 'Ruy Lopez', name: 'Coach' }
      });
      const createdText = textOf(created);
      const courseId = courseIdFrom(createdText);
      const token = tokenFrom(createdText);

      const drill = await harness.course.callTool({
        name: 'add_lesson',
        arguments: {
          course_id: courseId,
          author_token: token,
          lesson: { id: 'drill', kind: 'practice', title: 'Find the pin', chapter: 'history' }
        }
      });
      expect(drill.isError).toBeFalsy();
      expect(textOf(drill)).toContain('Added lesson drill (practice set)');

      // A practice lesson with no questions is reported, not rejected.
      const beforeQuiz = await harness.course.callTool({
        name: 'validate_course',
        arguments: { course_id: courseId }
      });
      expect(textOf(beforeQuiz)).toContain('has no questions to train');

      const drillQuiz = await harness.course.callTool({
        name: 'add_quiz',
        arguments: {
          course_id: courseId,
          author_token: token,
          quiz: {
            kind: 'choice',
            id: 'drill-q',
            prompt: 'Where does the bishop go?',
            options: [
              { id: 'b5', text: 'b5' },
              { id: 'c4', text: 'c4' }
            ],
            answerId: 'b5',
            explanation: 'Bb5 pins the knight.',
            lessonId: 'drill'
          }
        }
      });
      expect(drillQuiz.isError).toBeFalsy();

      const film = await harness.course.callTool({
        name: 'add_lesson',
        arguments: {
          course_id: courseId,
          author_token: token,
          lesson: {
            id: 'film',
            kind: 'video',
            title: 'Ruy Lopez documentary',
            chapter: 'history',
            provider: 'youtube',
            url: 'https://youtu.be/dQw4w9WgXcQ',
            channel: 'Chess School'
          }
        }
      });
      expect(film.isError).toBeFalsy();
      expect(textOf(film)).toContain('Added lesson film (video, YouTube · Chess School)');
      expect(
        harness.courses.get(courseId).lessons.find((lesson) => lesson.id === 'film')
      ).toMatchObject({
        kind: 'video',
        provider: 'youtube',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        channel: 'Chess School'
      });

      const anchored = await harness.course.callTool({
        name: 'add_lesson',
        arguments: {
          course_id: courseId,
          author_token: token,
          lesson: {
            ...infoLessonInput('morphy'),
            title: 'The Opera Game',
            anchor: { moves: ['e4', 'e5', 'Nf3', 'd6', 'd4', 'Bg4'] }
          }
        }
      });
      expect(anchored.isError).toBeFalsy();
      expect(textOf(anchored)).toContain(
        'morphy: The Opera Game — informational, 1 citations, own line'
      );

      const summary = await harness.course.callTool({
        name: 'get_course',
        arguments: { course_id: courseId }
      });
      expect(textOf(summary)).toContain('practice, 1 questions');
      expect(textOf(summary)).toContain('video, YouTube · Chess School');
    } finally {
      await harness.close();
    }
  });

  it('defaults the learner colour to the opening perspective', async () => {
    const harness = await setup();
    try {
      const listing = await harness.course.callTool({
        name: 'list_openings',
        arguments: { query: 'Caro' }
      });
      expect(textOf(listing)).toContain('learn as black');

      const line = await harness.course.callTool({
        name: 'get_opening_line',
        arguments: { opening: 'Caro-Kann Defense' }
      });
      expect(textOf(line)).toContain('Main perspective: black');

      const created = await harness.course.callTool({
        name: 'create_course',
        arguments: { opening: 'Caro-Kann Defense', name: 'Coach' }
      });
      const courseId = courseIdFrom(textOf(created));
      expect(textOf(created)).toContain('Learner plays black.');
      expect(harness.courses.get(courseId).side).toBe('black');

      const explicit = await harness.course.callTool({
        name: 'create_course',
        arguments: { opening: 'Caro-Kann Defense', side: 'white', name: 'Coach' }
      });
      expect(textOf(explicit)).toContain('Learner plays white.');

      // A Black gambit inside a White family: the Rousseau Gambit is an Italian
      // Game line, but the learner answers 1.e4 with 3...f5.
      const rousseau = await harness.course.callTool({
        name: 'create_course',
        arguments: { opening: 'Rousseau Gambit', name: 'Coach' }
      });
      expect(textOf(rousseau)).toContain('Learner plays black.');
      expect(harness.courses.get(courseIdFrom(textOf(rousseau))).side).toBe('black');
    } finally {
      await harness.close();
    }
  });

  it('rejects an invalid author token on the course endpoint', async () => {
    const harness = await setup();
    try {
      const created = await harness.course.callTool({
        name: 'create_course',
        arguments: { side: 'black', name: 'Coach' }
      });
      const courseId = courseIdFrom(textOf(created));

      const rejected = await harness.course.callTool({
        name: 'add_lesson',
        arguments: {
          course_id: courseId,
          author_token: 'deadbeef',
          lesson: lessonInput()
        }
      });
      expect(rejected.isError).toBe(true);
      expect(textOf(rejected)).toMatch(/author token/iu);

      // The game endpoint cannot edit courses either: the tool does not exist.
      await expect(
        harness.game.callTool({
          name: 'add_lesson',
          arguments: { course_id: courseId, author_token: 'deadbeef', lesson: lessonInput() }
        })
      ).rejects.toThrow(/not found/iu);
    } finally {
      await harness.close();
    }
  });
});
