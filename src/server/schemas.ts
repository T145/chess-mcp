import * as z from 'zod/v4';

import { UserError } from '../errors.js';
import type { AnalysisRequest } from '../shared/analysis.js';
import type { AttachCoachRequest, CoachMessageRequest } from '../shared/coach.js';
import type {
  CollectionRequest,
  CreateAnalysisRequest,
  UpdateAnalysisRequest
} from '../shared/analysisLibrary.js';
import { MAX_COLLECTION_NAME } from '../shared/analysisLibrary.js';
import type {
  CourseMoveInput,
  CreateCourseRequest,
  PublishCourseRequest,
  QuizAnswerRequest,
  ReadLessonRequest,
  StepAttemptRequest
} from '../shared/course.js';
import { CHESS_PLATFORMS } from '../shared/platforms.js';
import {
  PROFILE_IMAGE_MAX_LENGTH,
  type CreateGameRequest,
  type DrawRequest,
  type ImportGamesRequest,
  type JoinSeatRequest,
  type LinkProfileRequest,
  type MoveRequest,
  type PlatformGamesQuery,
  type ResignRequest,
  type SigninRequest,
  type SignupRequest,
  type SwapSeatsRequest,
  type UpdatePreferencesRequest,
  type UpdateProfileRequest
} from '../shared/protocol.js';
import type { PuzzleAttemptRequest, PuzzleHintRequest, PuzzleStats } from '../shared/puzzles.js';

const botSeatSchema = z.object({
  presetId: z.string().min(1).max(40),
  rating: z.number().int().min(0).max(5000).optional(),
  seed: z
    .number()
    .int()
    .min(0)
    .max(2 ** 31 - 1)
    .optional(),
  seat: z.enum(['white', 'black']).optional()
});

const platformSchema = z.enum(CHESS_PLATFORMS);

export const createGameSchema = z.object({
  name: z.string().min(1).max(40),
  color: z.enum(['white', 'black', 'random', 'none']),
  kind: z.enum(['human', 'llm']).optional(),
  timeControl: z.string().min(1).max(20).nullish(),
  fen: z.string().max(200).nullish(),
  profileToken: z.string().min(1).nullish(),
  bot: botSeatSchema.nullish(),
  // Two entries (one per side) is the bot-vs-bot case the web app creates.
  bots: z.array(botSeatSchema).min(1).max(2).nullish()
}) satisfies z.ZodType<CreateGameRequest>;

export const joinSeatSchema = z.object({
  name: z.string().min(1).max(40),
  seat: z.enum(['white', 'black']),
  kind: z.enum(['human', 'llm']).optional(),
  profileToken: z.string().min(1).nullish()
}) satisfies z.ZodType<JoinSeatRequest>;

export const updateProfileSchema = z.object({
  name: z.string().min(1).max(40).optional(),
  imageUrl: z.string().max(PROFILE_IMAGE_MAX_LENGTH).nullable().optional()
}) satisfies z.ZodType<UpdateProfileRequest>;

export const linkProfileSchema = z.object({
  platform: platformSchema,
  username: z.string().min(1).max(50)
}) satisfies z.ZodType<LinkProfileRequest>;

export const platformGamesSchema = z.object({
  platform: platformSchema,
  count: z.coerce.number().int().min(1).max(50).optional()
}) satisfies z.ZodType<PlatformGamesQuery>;

export const importGamesSchema = z.object({
  platform: platformSchema,
  count: z.number().int().min(1).max(50).optional(),
  games: z.array(z.string().min(1).max(100)).min(1).max(50).optional()
}) satisfies z.ZodType<ImportGamesRequest>;

export const signupSchema = z.object({
  username: z.string().min(3).max(24),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(40).optional()
}) satisfies z.ZodType<SignupRequest>;

export const signinSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(200)
}) satisfies z.ZodType<SigninRequest>;

export const preferencesSchema = z.object({
  pieceThemeId: z.string().min(1).max(64).nullable().optional(),
  boardThemeId: z.string().min(1).max(64).nullable().optional(),
  boardBackgroundId: z.string().min(1).max(64).nullable().optional()
}) satisfies z.ZodType<UpdatePreferencesRequest>;

export const moveSchema = z.object({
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

export const drawSchema = z.object({
  action: z.enum(['offer', 'accept', 'decline']),
  token: z.string().min(1).optional(),
  seat: z.enum(['white', 'black']).optional()
}) satisfies z.ZodType<DrawRequest>;

export const resignSchema = z.object({
  token: z.string().min(1).optional(),
  seat: z.enum(['white', 'black']).optional()
}) satisfies z.ZodType<ResignRequest>;

export const swapSeatsSchema = z.object({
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

export const createCourseSchema = z.object({
  name: z.string().min(1).max(40),
  side: z.enum(['white', 'black']).optional(),
  title: z.string().min(1).max(120).optional(),
  description: z.string().max(4_000).optional(),
  opening: courseOpeningSchema.nullish()
}) satisfies z.ZodType<CreateCourseRequest>;

export const publishCourseSchema = z.object({
  token: z.string().min(1)
}) satisfies z.ZodType<PublishCourseRequest>;

export const stepAttemptSchema = z.object({
  learnerId: z.string().min(1).max(64),
  ply: z.number().int().min(1),
  move: courseMoveSchema
}) satisfies z.ZodType<StepAttemptRequest>;

export const lessonReadSchema = z.object({
  learnerId: z.string().min(1).max(64)
}) satisfies z.ZodType<ReadLessonRequest>;

export const quizAnswerSchema = z.object({
  learnerId: z.string().min(1).max(64),
  answer: courseMoveSchema
}) satisfies z.ZodType<QuizAnswerRequest>;

/** Puzzle attempts accept UCI only: the board supplies from/to/promotion. */
export const puzzleAttemptSchema = z.object({
  move: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/u, 'Expected a UCI move'),
  step: z.number().int().min(0).max(40)
}) satisfies z.ZodType<PuzzleAttemptRequest>;

/** A hint request names the solver step it is for; the server derives the level. */
export const puzzleHintSchema = z.object({
  step: z.number().int().min(0).max(40)
}) satisfies z.ZodType<PuzzleHintRequest>;

const puzzleCounter = z.number().int().min(0).max(1_000_000);

/** Counters a browser seeds into a signed-in account that has none yet. */
export const puzzleStatsSchema = z.object({
  solved: puzzleCounter,
  attempted: puzzleCounter,
  streak: puzzleCounter,
  bestStreak: puzzleCounter
}) satisfies z.ZodType<PuzzleStats>;

/** A position search for the analysis board; depth and MultiPV clamp in the service. */
export const analysisRequestSchema = z.object({
  fen: z.string().min(1).max(200),
  depth: z.number().int().optional(),
  multipv: z.number().int().optional()
}) satisfies z.ZodType<AnalysisRequest>;

export const attachCoachSchema = z.object({
  personalityId: z.string().min(1).max(40).nullish(),
  name: z.string().min(1).max(40).optional(),
  avatar: z.string().min(1).max(PROFILE_IMAGE_MAX_LENGTH).optional(),
  systemPrompt: z.string().min(1).max(4_000).optional(),
  token: z.string().min(1).optional()
}) satisfies z.ZodType<AttachCoachRequest>;

export const coachMessageSchema = z.object({
  text: z.string().min(1).max(2_000),
  token: z.string().min(1).optional()
}) satisfies z.ZodType<CoachMessageRequest>;

export const coachTokenSchema = z.object({
  token: z.string().min(1).optional()
});

const savedAnalysisMoveSchema = z.object({
  uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/u, 'Expected a UCI move')
});

const collectionIdField = z.string().min(1).max(64).nullable().optional();

/** Save an analysis line; the server replays it to canonicalise UCI and SAN. */
export const createAnalysisSchema = z.object({
  name: z.string().max(80).optional(),
  startFen: z.string().min(1).max(200),
  moves: z.array(savedAnalysisMoveSchema).max(500),
  collectionId: collectionIdField
}) satisfies z.ZodType<CreateAnalysisRequest>;

export const updateAnalysisSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  collectionId: collectionIdField
}) satisfies z.ZodType<UpdateAnalysisRequest>;

/** Create or rename a library collection. */
export const analysisCollectionSchema = z.object({
  name: z.string().min(1).max(MAX_COLLECTION_NAME)
}) satisfies z.ZodType<CollectionRequest>;

/** Parse a request body, turning a schema failure into a 400 `UserError`. */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
      .join('; ');
    throw new UserError(`Invalid request: ${detail}`);
  }
  return result.data;
}
