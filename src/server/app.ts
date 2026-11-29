import { randomInt } from 'node:crypto';

import { createMcpExpressApp } from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Express, NextFunction, Request, Response } from 'express';
import * as z from 'zod/v4';

import { createCourseMcpServer } from '../courseMcp.js';
import type { ProgressStore } from '../courses/progress.js';
import { evaluateQuiz, evaluateStep } from '../courses/session.js';
import type { CourseStore } from '../courses/store.js';
import { UserError } from '../errors.js';
import { createMcpServer } from '../mcp.js';
import type { ReviewService } from '../review/service.js';
import type {
  CourseMoveInput,
  CreateCourseRequest,
  PublishCourseRequest,
  QuizAnswerRequest,
  StepAttemptRequest
} from '../shared/course.js';
import type { OpeningLine } from '../shared/openings.js';
import { openingSide } from '../shared/openings.js';
import { baseThemeCatalog } from '../shared/themes.js';
import { firstNonEmpty } from '../shared/text.js';
import type { ThemeAssetService } from '../themes/service.js';
import type {
  Color,
  CreateGameRequest,
  DrawRequest,
  EngineStatus,
  JoinSeatRequest,
  MoveRequest,
  OpeningStatus,
  ResignRequest,
  ReviewState,
  SwapSeatsRequest
} from '../shared/protocol.js';
import { findTimeControlPreset, timeControlIds, toClockConfig } from '../shared/timeControl.js';
import type { GameStore } from '../store.js';

const createGameSchema = z.object({
  name: z.string().min(1).max(40),
  color: z.enum(['white', 'black', 'random', 'none']),
  timeControl: z.string().min(1).max(20).nullish()
}) satisfies z.ZodType<CreateGameRequest>;

/** Resolve a preset id from a request into a clock config (or null = untimed). */
function parseTimeControl(id: string | null | undefined): ReturnType<typeof toClockConfig> | null {
  if (id === null || id === undefined || id.trim() === '') return null;
  const preset = findTimeControlPreset(id);
  if (!preset) {
    throw new UserError(`Unknown time control "${id}". Use one of: ${timeControlIds()}.`);
  }
  return toClockConfig(preset);
}

const joinSeatSchema = z.object({
  name: z.string().min(1).max(40),
  seat: z.enum(['white', 'black'])
}) satisfies z.ZodType<JoinSeatRequest>;

const moveSchema = z.object({
  move: z.union([
    z.string().min(1),
    z.object({
      from: z.string().min(2).max(2),
      to: z.string().min(2).max(2),
      promotion: z.enum(['q', 'r', 'b', 'n']).optional()
    })
  ]),
  token: z.string().min(1).optional(),
  note: z.string().max(500).optional()
}) satisfies z.ZodType<MoveRequest>;

const drawSchema = z.object({
  action: z.enum(['offer', 'accept', 'decline']),
  token: z.string().min(1).optional(),
  seat: z.enum(['white', 'black']).optional()
}) satisfies z.ZodType<DrawRequest>;

const resignSchema = z.object({
  token: z.string().min(1).optional(),
  seat: z.enum(['white', 'black']).optional()
}) satisfies z.ZodType<ResignRequest>;

const swapSeatsSchema = z.object({
  token: z.string().min(1)
}) satisfies z.ZodType<SwapSeatsRequest>;

const courseMoveSchema = z.union([
  z.string().min(1),
  z.object({
    from: z.string().min(2).max(2),
    to: z.string().min(2).max(2),
    promotion: z.enum(['q', 'r', 'b', 'n']).optional()
  })
]) satisfies z.ZodType<CourseMoveInput>;

const courseOpeningSchema = z.object({
  eco: z.string().min(1).max(8),
  name: z.string().min(1).max(160),
  moves: z.array(z.string().min(1)).min(1).max(60)
});

const createCourseSchema = z.object({
  name: z.string().min(1).max(40),
  side: z.enum(['white', 'black']).optional(),
  title: z.string().min(1).max(120).optional(),
  description: z.string().max(4_000).optional(),
  history: z.string().max(4_000).optional(),
  opening: courseOpeningSchema.nullish()
}) satisfies z.ZodType<CreateCourseRequest>;

const publishCourseSchema = z.object({
  token: z.string().min(1)
}) satisfies z.ZodType<PublishCourseRequest>;

const stepAttemptSchema = z.object({
  learnerId: z.string().min(1).max(64),
  ply: z.number().int().min(1),
  move: courseMoveSchema
}) satisfies z.ZodType<StepAttemptRequest>;

const quizAnswerSchema = z.object({
  learnerId: z.string().min(1).max(64),
  answer: courseMoveSchema
}) satisfies z.ZodType<QuizAnswerRequest>;

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
      .join('; ');
    throw new UserError(`Invalid request: ${detail}`);
  }
  return result.data;
}

export interface AppBundle {
  app: Express;
  /** Game-playing MCP tools only (mounted at /mcp). */
  mcpHandler: ReturnType<typeof createMcpHandler>;
  /**
   * Course-authoring MCP tools only (mounted at /mcp/courses), or null when no
   * course store is configured. Kept separate so a playing agent cannot consult
   * local lesson material through its tool list.
   */
  courseMcpHandler: ReturnType<typeof createMcpHandler> | null;
}

export interface AppOptions {
  readonly review?: ReviewService | null;
  readonly themes?: ThemeAssetService | null;
  readonly openings?: OpeningsRoutes | null;
  readonly courses?: CourseStore | null;
  readonly courseProgress?: ProgressStore | null;
}

/** The subset of OpeningService the HTTP API needs (easy to fake in tests). */
export interface OpeningsRoutes {
  statusInfo(): OpeningStatus;
  bookText(): string | null;
  etag(): string | null;
  retry(): void;
  /** Named opening lines for course authoring; optional for older fakes. */
  catalogText?(): string | null;
  catalogEtag?(): string | null;
  catalog?(): OpeningLine[] | null;
}

function unavailableOpeningsStatus(): OpeningStatus {
  return {
    phase: 'disabled',
    positions: 0,
    source: null,
    error: 'The opening book is not enabled on this server.'
  };
}

function unavailableEngineStatus(): EngineStatus {
  return {
    phase: 'unavailable',
    name: null,
    version: null,
    path: null,
    managed: false,
    depth: 14,
    download: null,
    error: 'Engine review is not enabled on this server.'
  };
}

function unavailableReviewState(gameId: string, moveCount: number): ReviewState {
  return {
    gameId,
    phase: 'failed',
    done: 0,
    total: moveCount + 1,
    review: null,
    error: 'Engine review is not enabled on this server.'
  };
}

export function createApp(store: Readonly<GameStore>, options: AppOptions = {}): AppBundle {
  const app = createMcpExpressApp();

  const mcpHandler = createMcpHandler(() => createMcpServer(store, options.review ?? null));
  const nodeHandler = toNodeHandler(mcpHandler);

  // Courses live on their own MCP endpoint. Keeping the tool lists disjoint is
  // deliberate: a client playing a game at /mcp must not be able to discover
  // local lesson material and consult it mid-game.
  const courses = options.courses ?? null;
  const courseProgress = options.courseProgress ?? null;
  const catalogSource = options.openings?.catalog
    ? { catalog: () => options.openings?.catalog?.() ?? null }
    : null;
  const courseMcpHandler = courses
    ? createMcpHandler(() => createCourseMcpServer(courses, catalogSource))
    : null;
  const courseNodeHandler = courseMcpHandler ? toNodeHandler(courseMcpHandler) : null;

  if (courseNodeHandler) {
    app.all('/mcp/courses', (req, res) => {
      void courseNodeHandler(req, res, req.body);
    });
  } else {
    app.all('/mcp/courses', (_req, res) => {
      res.status(503).json({ error: 'Course authoring is not enabled on this server.' });
    });
  }

  app.all('/mcp', (req, res) => {
    void nodeHandler(req, res, req.body);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, games: store.list().length });
  });

  app.get('/api/games', (_req, res) => {
    res.json({ games: store.list() });
  });

  app.get('/api/games/:id', (req, res) => {
    res.json({ game: store.getPublic(req.params.id) });
  });

  app.post('/api/games', (req, res) => {
    const body = parseBody(createGameSchema, req.body);
    const color: Color | 'none' =
      body.color === 'random' ? (randomInt(2) === 0 ? 'white' : 'black') : body.color;
    const timeControl = parseTimeControl(body.timeControl);
    const created = store.create({ as: color, name: body.name, kind: 'human', timeControl });
    res.status(201).json(created);
  });

  app.post('/api/games/:id/join', (req, res) => {
    const body = parseBody(joinSeatSchema, req.body);
    const joined = store.join(req.params.id, body.seat, body.name, 'human');
    res.json(joined);
  });

  app.post('/api/games/:id/swap-seats', (req, res) => {
    const body = parseBody(swapSeatsSchema, req.body);
    res.json(store.swapSeats(req.params.id, body.token));
  });

  app.post('/api/games/:id/moves', (req, res) => {
    const body = parseBody(moveSchema, req.body);
    const game = store.move(req.params.id, body.move, body.token, body.note);
    res.json({ game });
  });

  app.post('/api/games/:id/draw', (req, res) => {
    const body = parseBody(drawSchema, req.body);
    const game = store.draw(req.params.id, body.action, body.token, body.seat);
    res.json({ game });
  });

  app.post('/api/games/:id/resign', (req, res) => {
    const body = parseBody(resignSchema, req.body);
    const game = store.resign(req.params.id, body.token, body.seat);
    res.json({ game });
  });

  app.get('/api/courses', (req, res) => {
    if (!courses) {
      res.status(503).json({ error: 'Course authoring is not enabled on this server.' });
      return;
    }
    const all = courses.list();
    const learnerId = typeof req.query.learnerId === 'string' ? req.query.learnerId : '';
    if (!learnerId || !courseProgress) {
      res.json({ courses: all });
      return;
    }

    const progress: Record<string, ReturnType<ProgressStore['get']>> = {};
    for (const course of all) {
      const entry = courseProgress.get(course.id, learnerId);
      if (entry.updatedAt > 0 || entry.completed.length > 0 || Object.keys(entry.quiz).length > 0) {
        progress[course.id] = entry;
      }
    }
    res.json({ courses: all, progress });
  });

  app.get('/api/courses/:id', (req, res) => {
    if (!courses) {
      res.status(503).json({ error: 'Course authoring is not enabled on this server.' });
      return;
    }
    res.json({ course: courses.get(req.params.id) });
  });

  app.post('/api/courses', (req, res) => {
    if (!courses) {
      res.status(503).json({ error: 'Course authoring is not enabled on this server.' });
      return;
    }
    const body = parseBody(createCourseSchema, req.body);
    const opening = body.opening ?? null;
    const created = courses.create({
      title:
        body.title === undefined
          ? firstNonEmpty('Untitled', opening?.name)
          : firstNonEmpty('Untitled', body.title.trim()),
      side: body.side ?? (opening ? openingSide(opening.name, opening.moves) : 'white'),
      opening,
      authorKind: 'human',
      authorName: body.name,
      ...(body.description ? { description: body.description } : {}),
      ...(body.history ? { history: body.history } : {})
    });
    res.status(201).json(created);
  });

  app.post('/api/courses/:id/publish', (req, res) => {
    if (!courses) {
      res.status(503).json({ error: 'Course authoring is not enabled on this server.' });
      return;
    }
    const body = parseBody(publishCourseSchema, req.body);
    res.json({ course: courses.publish(req.params.id, body.token) });
  });

  app.delete('/api/courses/:id', (req, res) => {
    if (!courses) {
      res.status(503).json({ error: 'Course authoring is not enabled on this server.' });
      return;
    }
    courses.delete(req.params.id);
    courseProgress?.remove(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/courses/:id/progress', (req, res) => {
    if (!courses || !courseProgress) {
      res.status(503).json({ error: 'Course playback is not enabled on this server.' });
      return;
    }
    const course = courses.get(req.params.id);
    const learnerId = typeof req.query.learnerId === 'string' ? req.query.learnerId : '';
    res.json({ progress: courseProgress.get(course.id, learnerId) });
  });

  app.post('/api/courses/:id/lessons/:lessonId/attempt', (req, res) => {
    if (!courses || !courseProgress) {
      res.status(503).json({ error: 'Course playback is not enabled on this server.' });
      return;
    }
    const body = parseBody(stepAttemptSchema, req.body);
    const course = courses.get(req.params.id);
    const outcome = evaluateStep(course, req.params.lessonId, body.ply, body.move);
    const progress = outcome.accepted
      ? courseProgress.recordStep(course.id, body.learnerId, req.params.lessonId, body.ply)
      : courseProgress.get(course.id, body.learnerId);
    res.json({ ...outcome, progress });
  });

  app.post('/api/courses/:id/quizzes/:quizId/answer', (req, res) => {
    if (!courses || !courseProgress) {
      res.status(503).json({ error: 'Course playback is not enabled on this server.' });
      return;
    }
    const body = parseBody(quizAnswerSchema, req.body);
    const course = courses.get(req.params.id);
    const quiz = course.quizzes.find((candidate) => candidate.id === req.params.quizId);
    if (!quiz) throw new UserError(`Quiz not found: ${req.params.quizId}.`);
    const outcome = evaluateQuiz(quiz, body.answer);
    const progress = courseProgress.recordQuiz(
      course.id,
      body.learnerId,
      quiz.id,
      outcome.correct
    );
    res.json({ ...outcome, progress });
  });

  app.get('/api/engine', (_req, res) => {
    res.json({ engine: options.review?.engineStatus() ?? unavailableEngineStatus() });
  });

  app.get('/api/themes', (_req, res) => {
    res.json(options.themes?.catalog() ?? baseThemeCatalog());
  });

  app.get('/api/openings', (_req, res) => {
    res.json({ openings: options.openings?.statusInfo() ?? unavailableOpeningsStatus() });
  });

  app.get('/api/openings/book', (req, res) => {
    const text = options.openings?.bookText() ?? null;
    if (!text) {
      res.status(503).json({ error: 'The opening book is not ready yet.' });
      return;
    }

    const etag = options.openings?.etag() ?? null;
    if (etag) {
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
      const ifNoneMatch = req.headers['if-none-match'];
      const candidates =
        typeof ifNoneMatch === 'string' ? ifNoneMatch.split(',').map((value) => value.trim()) : [];
      if (candidates.includes(etag)) {
        res.status(304).end();
        return;
      }
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(text);
  });

  app.post('/api/openings/install', (_req, res) => {
    if (!options.openings) {
      res.status(503).json({ error: 'The opening book is not enabled on this server.' });
      return;
    }
    options.openings.retry();
    res.status(202).json({ openings: options.openings.statusInfo() });
  });

  app.get('/api/openings/catalog', (req, res) => {
    const text = options.openings?.catalogText?.() ?? null;
    if (!text) {
      res.status(503).json({ error: 'The opening catalog is not ready yet.' });
      return;
    }

    const etag = options.openings?.catalogEtag?.() ?? null;
    if (etag) {
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
      const ifNoneMatch = req.headers['if-none-match'];
      const candidates =
        typeof ifNoneMatch === 'string' ? ifNoneMatch.split(',').map((value) => value.trim()) : [];
      if (candidates.includes(etag)) {
        res.status(304).end();
        return;
      }
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(text);
  });

  app.get('/theme-assets/:themeId/:file', (req, res) => {
    const file = options.themes?.assetFile(req.params.themeId, req.params.file);
    if (!file) {
      res.status(404).json({ error: 'Theme asset not found' });
      return;
    }
    res.sendFile(file);
  });

  app.post('/api/engine/install', (_req, res) => {
    if (!options.review) {
      res.status(503).json({ error: 'Engine review is not enabled on this server.' });
      return;
    }
    options.review.retryEngineInstall();
    res.status(202).json({ engine: options.review.engineStatus() });
  });

  app.get('/api/games/:id/review', (req, res) => {
    if (!options.review) {
      const game = store.getPublic(req.params.id);
      res.json({ review: unavailableReviewState(game.id, game.moves.length) });
      return;
    }
    res.json({ review: options.review.state(req.params.id) });
  });

  app.post('/api/games/:id/review', (req, res) => {
    if (!options.review) {
      res.status(503).json({ error: 'Engine review is not enabled on this server.' });
      return;
    }
    res.status(202).json({ review: options.review.start(req.params.id) });
  });

  app.delete('/api/games/:id', (req, res) => {
    store.delete(req.params.id);
    res.json({ ok: true });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof UserError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  });

  return { app, mcpHandler, courseMcpHandler };
}
