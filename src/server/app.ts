import { randomInt } from 'node:crypto';

import { createMcpExpressApp } from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Express, NextFunction, Request, Response } from 'express';
import * as z from 'zod/v4';

import { createCourseMcpServer } from '../courseMcp.js';
import type { PositionEngine } from '../courses/analysis.js';
import type { ProgressRoutes } from '../courses/progress.js';
import { evaluateQuiz, evaluateStep } from '../courses/session.js';
import type { CourseRoutes } from '../courses/store.js';
import { UserError } from '../errors.js';
import { AuthError } from '../authError.js';
import { createMcpServer } from '../mcp.js';
import type { ProfileRoutes } from '../profiles/store.js';
import type { ReviewRoutes } from '../review/service.js';
import { newBotSeed } from '../bots/random.js';
import {
  BOT_PRESETS,
  botDisplayName,
  findBotPreset,
  resolveBotRating,
  type BotPreset
} from '../shared/bots.js';
import type {
  CourseMoveInput,
  CreateCourseRequest,
  PublishCourseRequest,
  ProgressView,
  QuizAnswerRequest,
  StepAttemptRequest
} from '../shared/course.js';
import { openingSide } from '../shared/openings.js';
import type { OpeningLine } from '../shared/openings.js';
import { baseThemeCatalog, isThemeId } from '../shared/themes.js';
import { firstNonEmpty } from '../shared/text.js';
import type { ThemeRoutes } from '../themes/service.js';
import {
  PROFILE_IMAGE_MAX_LENGTH,
  type BotSeatRequest,
  type Color,
  type CreateGameRequest,
  type DrawRequest,
  type EngineStatus,
  type JoinSeatRequest,
  type MoveRequest,
  type OpeningStatus,
  type PublicProfile,
  type ResignRequest,
  type ReviewState,
  type SigninRequest,
  type SignupRequest,
  type SwapSeatsRequest,
  type UpdatePreferencesRequest,
  type UpdateProfileRequest
} from '../shared/protocol.js';
import { findTimeControlPreset, timeControlIds, toClockConfig } from '../shared/timeControl.js';
import type { GameStore } from '../store.js';

const botSeatSchema = z.object({
  presetId: z.string().min(1).max(40),
  rating: z.number().int().min(0).max(5000).optional(),
  seed: z.number().int().min(0).max(2 ** 31 - 1).optional(),
  seat: z.enum(['white', 'black']).optional()
});

const createGameSchema = z.object({
  name: z.string().min(1).max(40),
  color: z.enum(['white', 'black', 'random', 'none']),
  timeControl: z.string().min(1).max(20).nullish(),
  profileToken: z.string().min(1).nullish(),
  bot: botSeatSchema.nullish(),
  // Two entries (one per side) is the bot-vs-bot case the web app creates.
  bots: z.array(botSeatSchema).min(1).max(2).nullish()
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

/** The side opposite a claimed seat, or null for a game with no seat. */
function oppositeSeat(seat: Color | null): Color | null {
  if (seat === 'white') return 'black';
  if (seat === 'black') return 'white';
  return null;
}

const joinSeatSchema = z.object({
  name: z.string().min(1).max(40),
  seat: z.enum(['white', 'black']),
  profileToken: z.string().min(1).nullish()
}) satisfies z.ZodType<JoinSeatRequest>;

const updateProfileSchema = z.object({
  name: z.string().min(1).max(40).optional(),
  imageUrl: z.string().max(PROFILE_IMAGE_MAX_LENGTH).nullable().optional()
}) satisfies z.ZodType<UpdateProfileRequest>;

const signupSchema = z.object({
  username: z.string().min(3).max(24),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(40).optional()
}) satisfies z.ZodType<SignupRequest>;

const signinSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(200)
}) satisfies z.ZodType<SigninRequest>;

const preferencesSchema = z.object({
  themeId: z.string().min(1).max(64).nullable()
}) satisfies z.ZodType<UpdatePreferencesRequest>;

const SESSION_COOKIE = 'chess_mcp_session';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;

/** The slice of an Express request the session helpers need. */
interface CookieRequest {
  readonly headers: { readonly cookie?: string | undefined };
}

function sessionTokenFrom(req: CookieRequest): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== SESSION_COOKIE) continue;
    const value = rest.join('=');
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** The account signed in by the request's session cookie, if any. */
function sessionProfile(
  profiles: ProfileRoutes | null,
  req: CookieRequest
): PublicProfile | null {
  if (!profiles) return null;
  const token = sessionTokenFrom(req);
  return token ? profiles.sessionProfile(token) : null;
}

function requireSession(
  profiles: ProfileRoutes | null,
  req: CookieRequest
): PublicProfile {
  const profile = sessionProfile(profiles, req);
  if (!profile) throw new AuthError('Sign in to continue.');
  return profile;
}

function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_MS
  });
}

function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** An explicit token wins; otherwise a signed-in browser uses its session. */
function actingToken(req: CookieRequest, explicit: string | undefined): string | undefined {
  return explicit && explicit.length > 0 ? explicit : (sessionTokenFrom(req) ?? undefined);
}

/** Resolve an optional profile token to its profile, or null when absent. */
function profileFromToken(
  profiles: ProfileRoutes | null,
  token: string | null | undefined
): PublicProfile | null {
  if (!token) return null;
  if (!profiles) throw new UserError('Profiles are not enabled on this server.');
  const profile = profiles.profileForToken(token);
  if (!profile) throw new UserError('Invalid profile token.');
  return profile;
}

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
  token: z.string().min(1).optional()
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
  readonly review?: ReviewRoutes | null;
  readonly themes?: ThemeRoutes | null;
  readonly openings?: OpeningsRoutes | null;
  readonly courses?: CourseRoutes | null;
  readonly courseProgress?: ProgressRoutes | null;
  readonly profiles?: ProfileRoutes | null;
  /** Engine used by the course endpoint's read-only analyze_position tool. */
  readonly engine?: PositionEngine | null;
  /** Answers whether a bot preset's engine is installed on this machine. */
  readonly bots?: BotsRoutes | null;
}

/** The slice of the bot cache the HTTP API needs (easy to fake in tests). */
export interface BotsRoutes {
  installed(presetId: string): boolean;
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

  const profiles = options.profiles ?? null;
  const mcpHandler = createMcpHandler(() =>
    createMcpServer(store, options.review ?? null, profiles)
  );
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
    ? createMcpHandler(() => createCourseMcpServer(courses, catalogSource, options.engine ?? null))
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

  app.post('/api/auth/signup', (req, res) => {
    if (!profiles) {
      res.status(503).json({ error: 'Accounts are not enabled on this server.' });
      return;
    }
    const body = parseBody(signupSchema, req.body);
    const auth = profiles.signup({
      username: body.username,
      password: body.password,
      ...(body.name ? { name: body.name } : {})
    });
    setSessionCookie(res, auth.sessionToken);
    res.status(201).json({ profile: auth.profile });
  });

  app.post('/api/auth/signin', (req, res) => {
    if (!profiles) {
      res.status(503).json({ error: 'Accounts are not enabled on this server.' });
      return;
    }
    const body = parseBody(signinSchema, req.body);
    const auth = profiles.signin(body.username, body.password);
    setSessionCookie(res, auth.sessionToken);
    res.json({ profile: auth.profile });
  });

  app.post('/api/auth/signout', (req, res) => {
    const token = sessionTokenFrom(req);
    if (token && profiles) profiles.signout(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/session', (req, res) => {
    res.json({ profile: sessionProfile(profiles, req) });
  });

  app.get('/api/preferences', (req, res) => {
    if (!profiles) {
      res.status(503).json({ error: 'Preferences are not enabled on this server.' });
      return;
    }
    const actor = requireSession(profiles, req);
    res.json({ themeId: profiles.theme(actor.id) });
  });

  app.put('/api/preferences', (req, res) => {
    if (!profiles) {
      res.status(503).json({ error: 'Preferences are not enabled on this server.' });
      return;
    }
    const actor = requireSession(profiles, req);
    const body = parseBody(preferencesSchema, req.body);
    if (body.themeId !== null && !isThemeId(body.themeId)) {
      throw new UserError(`Unknown theme "${body.themeId}".`);
    }
    res.json({ themeId: profiles.setTheme(actor.id, body.themeId) });
  });

  app.get('/api/profiles/:id', (req, res) => {
    if (!profiles) {
      res.status(503).json({ error: 'Profiles are not enabled on this server.' });
      return;
    }
    const profile = profiles.get(req.params.id);
    res.json({ profile, games: store.gamesForProfile(profile.id) });
  });

  app.patch('/api/profiles/:id', (req, res) => {
    if (!profiles) {
      res.status(503).json({ error: 'Profiles are not enabled on this server.' });
      return;
    }
    const actor = requireSession(profiles, req);
    if (actor.id !== req.params.id.trim().toLowerCase()) {
      throw new AuthError('You can only edit your own profile.', 403);
    }
    const body = parseBody(updateProfileSchema, req.body);
    res.json({ profile: profiles.update(actor.id, body) });
  });

  app.get('/api/games', (_req, res) => {
    res.json({ games: store.list() });
  });

  app.get('/api/bots', (_req, res) => {
    res.json({
      bots: BOT_PRESETS.map((preset) => ({
        id: preset.id,
        name: preset.name,
        style: preset.style,
        ratingNote: preset.ratingNote,
        license: preset.license,
        source: preset.source,
        ratings: preset.ratings,
        defaultRating: preset.defaultRating,
        installed: options.bots?.installed(preset.id) ?? false
      }))
    });
  });

  app.get('/api/games/:id', (req, res) => {
    res.json({ game: store.getPublic(req.params.id) });
  });

  app.post('/api/games', (req, res) => {
    const body = parseBody(createGameSchema, req.body);
    const color: Color | 'none' =
      body.color === 'random' ? (randomInt(2) === 0 ? 'white' : 'black') : body.color;
    const timeControl = parseTimeControl(body.timeControl);
    const profile =
      profileFromToken(profiles, body.profileToken) ?? sessionProfile(profiles, req);

    // Validate every bot before anything is created: a rejected seat must not
    // leave an empty game behind.
    type PreparedBot = {
      preset: BotPreset;
      rating: number;
      seat: Color;
      seed?: number;
    };

    const prepareBot = (request: Readonly<BotSeatRequest>, seat: Color): PreparedBot => {
      if (!options.bots) {
        throw new UserError('Bots are disabled on this server (--no-bots).');
      }
      if (seat === color) throw new UserError('The bot cannot take your seat.');

      const preset = findBotPreset(request.presetId);
      if (!preset) {
        throw new UserError(
          `Unknown bot "${request.presetId}". Use one of: ${BOT_PRESETS.map((entry) => entry.id).join(', ')}.`
        );
      }
      if (!options.bots.installed(preset.id)) {
        throw new UserError(
          `${preset.name} is not installed. Run: pnpm bots install ${preset.id}`
        );
      }

      let rating: number;
      try {
        rating = resolveBotRating(preset, request.rating ?? null);
      } catch (error) {
        throw new UserError(error instanceof Error ? error.message : String(error));
      }
      return {
        preset,
        rating,
        seat,
        ...(request.seed === undefined ? {} : { seed: request.seed })
      };
    };

    if (body.bot && body.bots) {
      throw new UserError('Pass either "bot" (one bot) or "bots" (explicit seats), not both.');
    }

    const botSeats: PreparedBot[] = [];
    if (body.bots) {
      // Explicit bot seats make a game nobody plays: both sides are engines, so
      // there is no human seat to claim and the creator spectates.
      if (color !== 'none') {
        throw new UserError('A game with explicit "bots" needs color "none" (spectate).');
      }
      for (const request of body.bots) {
        if (!request.seat) {
          throw new UserError('Each entry in "bots" needs a seat ("white" or "black").');
        }
        botSeats.push(prepareBot(request, request.seat));
      }
      if (new Set(botSeats.map((entry) => entry.seat)).size !== botSeats.length) {
        throw new UserError('Each bot in "bots" must take a different seat.');
      }
    } else if (body.bot) {
      const seat = body.bot.seat ?? oppositeSeat(color === 'none' ? null : color);
      if (!seat) throw new UserError('Pass bot.seat when the game has no human seat.');
      botSeats.push(prepareBot(body.bot, seat));
    }

    const created = store.create({
      as: color,
      name: profile?.name ?? body.name,
      kind: 'human',
      timeControl,
      profileId: profile?.id ?? null
    });

    if (botSeats.length > 0) {
      // Fill Black first so a White bot is only scheduled once both seats exist.
      for (const seat of ['black', 'white'] as const) {
        const bot = botSeats.find((entry) => entry.seat === seat);
        if (!bot) continue;
        store.fillBotSeat(created.game.id, seat, {
          presetId: bot.preset.id,
          rating: bot.rating,
          seed: bot.seed ?? newBotSeed(),
          name: botDisplayName(bot.preset, bot.rating)
        });
      }
      res.status(201).json({ ...created, game: store.getPublic(created.game.id) });
      return;
    }

    res.status(201).json(created);
  });

  app.post('/api/games/:id/join', (req, res) => {
    const body = parseBody(joinSeatSchema, req.body);
    const profile =
      profileFromToken(profiles, body.profileToken) ?? sessionProfile(profiles, req);
    const joined = store.join(
      req.params.id,
      body.seat,
      profile?.name ?? body.name,
      'human',
      profile?.id ?? null
    );
    res.json(joined);
  });

  app.post('/api/games/:id/swap-seats', (req, res) => {
    const body = parseBody(swapSeatsSchema, req.body);
    const token = actingToken(req, body.token);
    if (!token) throw new AuthError('Sign in or pass a seat token to swap seats.');
    res.json(store.swapSeats(req.params.id, token));
  });

  app.post('/api/games/:id/moves', (req, res) => {
    const body = parseBody(moveSchema, req.body);
    const game = store.move(
      req.params.id,
      body.move,
      actingToken(req, body.token),
      body.note
    );
    res.json({ game });
  });

  app.post('/api/games/:id/draw', (req, res) => {
    const body = parseBody(drawSchema, req.body);
    const game = store.draw(
      req.params.id,
      body.action,
      actingToken(req, body.token),
      body.seat
    );
    res.json({ game });
  });

  app.post('/api/games/:id/resign', (req, res) => {
    const body = parseBody(resignSchema, req.body);
    const game = store.resign(req.params.id, actingToken(req, body.token), body.seat);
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

    const progress: Record<string, ProgressView> = {};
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
