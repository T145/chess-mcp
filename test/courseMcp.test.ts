import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { createApp, type OpeningsRoutes } from '../src/server/app.js';
import { CourseStore } from '../src/courses/store.js';
import { GameStore } from '../src/store.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const OPENINGS: OpeningsRoutes = {
  statusInfo: () => ({ phase: 'ready', positions: 1, source: null, error: null }),
  bookText: () => null,
  etag: () => null,
  retry: () => {},
  catalog: () => [
    { eco: 'C60', name: 'Ruy Lopez', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] },
    { eco: 'B10', name: 'Caro-Kann Defense', moves: ['e4', 'c6'] }
  ]
};

type ToolResult = Awaited<ReturnType<Client['callTool']>>;

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- reads the MCP result
function textOf(result: ToolResult): string {
  const blocks = result.content as { type: string; text?: string }[];
  return blocks
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n');
}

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
    title: 'The Ruy Lopez',
    history: 'Named after the Spanish priest Ruy Lopez de Segura.',
    startFen: START,
    side: 'white',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    steps: [
      { ply: 1, prompt: 'Claim the centre.' },
      { ply: 3, prompt: 'Attack e5.', expected: ['Nf3'], explanation: 'Nf3 attacks e5.' }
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

async function setup(): Promise<Harness> {
  const courses = new CourseStore();
  const { app, mcpHandler, courseMcpHandler } = createApp(new GameStore(), {
    courses,
    openings: OPENINGS
  });
  const server = createServer((req, res) => { app(req, res); });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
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
      if (courseMcpHandler) await courseMcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
    }
  };
}

describe('course MCP endpoint', () => {
  it('publishes a tool list that is disjoint from the game endpoint', async () => {
    const harness = await setup();
    try {
      const gameTools = (await harness.game.listTools()).tools.map((tool) => tool.name);
      const courseTools = (await harness.course.listTools()).tools.map((tool) => tool.name);

      expect(gameTools).toContain('make_move');
      expect(gameTools).toContain('create_game');
      expect(gameTools).not.toContain('create_course');
      expect(gameTools).not.toContain('list_openings');
      expect(gameTools).not.toContain('set_course_history');

      expect(courseTools).toContain('create_course');
      expect(courseTools).toContain('add_lesson');
      expect(courseTools).toContain('add_quiz');
      expect(courseTools).toContain('set_course_history');
      expect(courseTools).not.toContain('make_move');
      expect(courseTools).not.toContain('wait_for_move');
      expect(courseTools).not.toContain('join_game');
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
          name: 'Coach',
          history: 'The opening was analysed by Ruy Lopez in 1561.'
        }
      });
      const createdText = textOf(created);
      const courseId = courseIdFrom(createdText);
      const token = tokenFrom(createdText);
      expect(createdText).toContain('no game or board tools');

      const history = await harness.course.callTool({
        name: 'set_course_history',
        arguments: {
          course_id: courseId,
          author_token: token,
          history: 'Course history from the authoring agent.'
        }
      });
      expect(textOf(history)).toContain('Course history updated.');

      const lesson = await harness.course.callTool({
        name: 'add_lesson',
        arguments: { course_id: courseId, author_token: token, lesson: lessonInput() }
      });
      expect(lesson.isError).toBeFalsy();
      expect(textOf(lesson)).toContain('Added lesson intro');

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
      expect(textOf(fetched)).toContain('Named after the Spanish priest');
      expect(textOf(fetched)).toContain('Course history from the authoring agent.');
      expect(textOf(fetched)).toContain('c4 does not pin the knight.');
      expect(textOf(fetched)).toContain('Look for a move that pins the knight.');
      expect(textOf(fetched)).toContain('JSON:');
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
    } finally {
      await harness.close();
    }
  });

  it('returns 503 on /mcp/courses when courses are disabled', async () => {
    const { app, mcpHandler } = createApp(new GameStore());
    const server = createServer((req, res) => { app(req, res); });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const port = (server.address() as AddressInfo).port;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/mcp/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      expect(response.status).toBe(503);
      expect(await response.text()).toMatch(/not enabled/ui);

      const gameResponse = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(gameResponse.status).toBe(200);
    } finally {
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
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
      expect(textOf(rejected)).toMatch(/author token/ui);

      // The game endpoint cannot edit courses either: the tool does not exist.
      await expect(
        harness.game.callTool({
          name: 'add_lesson',
          arguments: { course_id: courseId, author_token: 'deadbeef', lesson: lessonInput() }
        })
      ).rejects.toThrow(/not found/ui);
    } finally {
      await harness.close();
    }
  });
});
