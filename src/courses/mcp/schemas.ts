import * as z from 'zod/v4';

export const COURSE_ID = z.string().min(1).describe('Course id, for example "3f9c2a1b".');

export const AUTHOR_TOKEN = z
  .string()
  .min(1)
  .describe('Author token returned by create_course. Required to modify the course.');

const stepSchema = z.object({
  ply: z.number().int().min(1).describe('1-based ply of the position to ask about.'),
  prompt: z.string().min(1).describe('What the learner should do here.'),
  hint: z.string().optional(),
  explanation: z.string().optional().describe('Feedback shown after the correct move.'),
  expected: z
    .array(z.string())
    .optional()
    .describe('Accepted SAN moves. Defaults to the lesson mainline move at this ply.')
});

const variationSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  fromPly: z.number().int().min(0).describe('0 = lesson start; otherwise the ply to branch from.'),
  moves: z.array(z.string()).min(1).describe('SAN moves for the variation.'),
  comment: z.string().optional(),
  side: z
    .enum(['white', 'black'])
    .optional()
    .describe('Optional perspective override, e.g. a White side line in a Black course.')
});

export const lessonSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  intro: z.string().optional(),
  history: z.string().optional().describe('Historical context shown in the History tab.'),
  startFen: z.string().min(1).describe('Start position; use the standard start FEN for theory.'),
  moves: z.array(z.string()).min(1).describe('Mainline SAN moves.'),
  steps: z.array(stepSchema).describe('Prompts attached to mainline plies.'),
  variations: z.array(variationSchema).optional(),
  side: z
    .enum(['white', 'black'])
    .optional()
    .describe('Optional perspective override for this lesson; defaults to the course side.')
});

export const quizSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('move'),
    id: z.string().min(1),
    prompt: z.string().min(1),
    fen: z.string().min(1),
    accepted: z.array(z.string()).min(1).describe('Accepted SAN moves in that position.'),
    explanation: z.string().optional().describe('Shown after a correct answer.'),
    wrongFeedback: z
      .string()
      .optional()
      .describe('Fallback shown after an incorrect move, when feedbackByMove has no entry.'),
    feedbackByMove: z
      .record(z.string(), z.string())
      .optional()
      .describe(
        'Feedback keyed by the SAN move the learner tried. Preferred over wrongFeedback: ' +
          'any legal move can be played, so explain the likely tries by name.'
      ),
    lessonId: z.string().optional()
  }),
  z.object({
    kind: z.literal('choice'),
    id: z.string().min(1),
    prompt: z.string().min(1),
    options: z
      .array(
        z.object({
          id: z.string().min(1),
          text: z.string().min(1),
          feedback: z
            .string()
            .optional()
            .describe('Shown when the learner picks this option (usually a wrong one).')
        })
      )
      .min(2)
      .max(8),
    answerId: z.string().min(1),
    explanation: z.string().optional().describe('Shown after a correct answer.'),
    wrongFeedback: z
      .string()
      .optional()
      .describe('Fallback feedback for a wrong option that has no feedback of its own.'),
    lessonId: z.string().optional()
  })
]);
