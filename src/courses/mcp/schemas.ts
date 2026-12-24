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

const citationSchema = z.object({
  title: z
    .string()
    .min(1)
    .describe(
      'Full academic reference: work title, then journal, volume(issue) and pages or ' +
        'publisher and edition — e.g. "An investigation into the openings used by top 100 ' +
        'chess players. International Journal of Performance Analysis in Sport, 6(1), 149–160".'
    ),
  url: z
    .string()
    .min(1)
    .describe(
      'Stable http(s) link that opens the source itself: the DOI for an article, an Open ' +
        'Library or Google Books page for a book, chessgames.com for a game score. For a ' +
        'paywalled or blocked page, add an Internet Archive copy and name it in the title.'
    ),
  author: z
    .string()
    .optional()
    .describe(
      'Author as "Surname, Initial." (organisations and "Wikipedia contributors" as named).'
    ),
  year: z.string().optional().describe('Publication year, e.g. "1996".')
});

const LESSON_FIELDS = {
  id: z.string().min(1),
  title: z.string().min(1),
  intro: z.string().optional(),
  chapter: z
    .string()
    .optional()
    .describe(
      'Chapter id from add_chapter. Lessons without one fall into a trailing "Lessons" group.'
    )
};

export const lessonSchema = z.discriminatedUnion('kind', [
  z.object({
    ...LESSON_FIELDS,
    kind: z.literal('interactive').describe('A lesson practised on the board.'),
    startFen: z.string().min(1).describe('Start position; use the standard start FEN for theory.'),
    moves: z.array(z.string()).min(1).describe('Mainline SAN moves.'),
    steps: z.array(stepSchema).describe('Prompts attached to mainline plies.'),
    variations: z.array(variationSchema).optional(),
    side: z
      .enum(['white', 'black'])
      .optional()
      .describe('Optional perspective override for this lesson; defaults to the course side.')
  }),
  z.object({
    ...LESSON_FIELDS,
    kind: z.literal('informational').describe('Reading material about the opening.'),
    body: z.string().min(1).describe('The lesson text. Newlines separate paragraphs.'),
    citations: z
      .array(citationSchema)
      .min(1)
      .describe('External sources for the claims in the body. At least one is required.'),
    anchor: z
      .object({
        startFen: z
          .string()
          .optional()
          .describe('Position the line starts from; the standard start when omitted.'),
        moves: z
          .array(z.string())
          .min(1)
          .describe('SAN line the reading’s move mentions replay against.')
      })
      .optional()
      .describe(
        'Replay the reading’s moves against this line instead of the course opening — e.g. a famous game in the history chapter.'
      )
  }),
  z.object({
    ...LESSON_FIELDS,
    kind: z
      .literal('practice')
      .describe(
        'A practice set: the lesson is its quiz questions, added with add_quiz and lessonId.'
      )
  }),
  z.object({
    ...LESSON_FIELDS,
    title: z
      .string()
      .min(1)
      .describe(
        'The video\'s own title. Do not prefix it with "Video:" — the play icon marks the ' +
          'kind, and the platform and channel are shown beside it.'
      ),
    kind: z.literal('video').describe('A video or stream watched as a lesson.'),
    provider: z.enum(['youtube', 'twitch', 'kick']).describe('Platform hosting the video.'),
    url: z
      .string()
      .min(1)
      .describe(
        'Watch URL: a YouTube video (watch, youtu.be, live, shorts), a Twitch channel ' +
          '(twitch.tv/<channel>) or VOD (twitch.tv/videos/<id>), or a Kick channel ' +
          '(kick.com/<channel>) or VOD (kick.com/<channel>/videos/<id>).'
      ),
    channel: z
      .string()
      .min(1)
      .describe(
        'Channel or publisher name, shown with the platform beside the icon — e.g. ' +
          '"Chess School" renders as "YouTube · Chess School".'
      )
  })
]);

export const chapterSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  testQuizzes: z
    .array(z.string())
    .optional()
    .describe(
      'Quiz ids (added with add_quiz, without lessonId) that form the chapter test. ' +
        'It unlocks once every lesson in the chapter is complete; passing it unlocks the next chapter.'
    )
});

const QUIZ_LESSON_ID = z
  .string()
  .optional()
  .describe(
    'Lesson the quiz ends. Omit it for a course-test question: a lesson quiz may test recall ' +
      'or understanding (Bloom taxonomy 1–2), while a course test should apply the idea (Bloom 3).'
  );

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
      .describe(
        'Fallback shown after an incorrect move, when feedbackByMove has no entry. Say why ' +
          'the tried move is wrong without naming or describing the correct move.'
      ),
    feedbackByMove: z
      .record(z.string(), z.string())
      .optional()
      .describe(
        'Feedback keyed by the SAN move the learner tried. Preferred over wrongFeedback: ' +
          'any legal move can be played, so explain the likely tries by name. Each text says ' +
          'why that move falls short and never names or describes the correct move.'
      ),
    lessonId: QUIZ_LESSON_ID
  }),
  z.object({
    kind: z.literal('choice'),
    id: z.string().min(1),
    prompt: z.string().min(1),
    options: z
      .array(
        z.object({
          id: z.string().min(1),
          text: z
            .string()
            .min(1)
            .describe(
              'Option text. Keep every option about the same length and shape so wording ' +
                'does not hint at the answer.'
            ),
          feedback: z
            .string()
            .optional()
            .describe(
              'Shown when the learner picks this option (usually a wrong one). Say why it ' +
                'is wrong without naming or describing the correct option.'
            )
        })
      )
      .min(2)
      .max(8)
      .describe('2–8 options, shown shuffled; their position never gives the answer away.'),
    answerId: z
      .string()
      .min(1)
      .describe(
        'Id of the correct option. The app shuffles the options on each viewing until the ' +
          'question is answered correctly, so its place in the list is not a cue.'
      ),
    explanation: z.string().optional().describe('Shown after a correct answer.'),
    wrongFeedback: z
      .string()
      .optional()
      .describe('Fallback feedback for a wrong option that has no feedback of its own.'),
    lessonId: QUIZ_LESSON_ID
  })
]);
