const TOKEN_PREFIX = 'chess-mcp:course-token:';

export function getCourseToken(courseId: string): string | null {
  try {
    return window.localStorage.getItem(`${TOKEN_PREFIX}${courseId}`);
  } catch {
    return null;
  }
}

export function saveCourseToken(courseId: string, token: string): void {
  try {
    window.localStorage.setItem(`${TOKEN_PREFIX}${courseId}`, token);
  } catch {
    // Without storage the prompt is shown once on the page that created it.
  }
}

/**
 * The copy-paste prompt that hands a freshly created course to the authoring
 * agent. The token is the only way that agent can modify the course, and it
 * lives on the course endpoint, never the game endpoint.
 *
 * `context` is the seed description: a course created from a finished game
 * carries the literal move list and the engine's key moments, while one created
 * from the opening picker (or left free-form) has none. Without it there is no
 * played line to replay, so the prompt asks for catalog-plus-engine theory
 * rather than a walkthrough of a game that does not exist.
 */
export function courseAuthorPrompt(
  origin: string,
  courseId: string,
  token: string,
  title: string,
  context?: string
): string {
  const trimmedContext = context?.trim() ?? '';
  const seeded = trimmedContext.length > 0;
  return [
    `Use the chess course MCP server at ${origin}/mcp/courses.`,
    `Author course ${courseId} ("${title}") with the author token ${token}.`,
    '',
    ...(seeded ? ['Use this context for the course:', trimmedContext, ''] : []),
    ...(seeded ? gameSeedRules() : theorySeedRules()),
    ...sharedRules()
  ].join('\n');
}

/** Rules for a course seeded from a finished game: replay the line that was played. */
function gameSeedRules(): readonly string[] {
  return [
    'The point of a course built from a game is to learn what should have been',
    'played, so follow the whole literal line rather than only the theory:',
    '- Read the context first. It lists the complete move line and, for each key',
    '  moment, the move played, its cost, and the engine best move.',
    '- Replay that line move by move. Every game move belongs in a lesson mainline',
    '  (`moves`), in order, so the learner walks through the game that was played,',
    '  mistakes included.',
    '- Branch at the real decisions. A variation starts from a position the game',
    '  reached (`fromPly` = the ply the branch leaves from) and shows the played',
    '  move, the engine best move, or a named theory line; use `comment` for what',
    '  each side gains or loses. If a blunder had a clever refutation, branch there.',
    '- Check claims with analyze_position: it returns the evaluation, best move and',
    '  main line for any FEN (and any SAN continuation), so write what a move was',
    '  worth instead of guessing, and quote the number when you call something a',
    '  blunder.',
    '- Then teach the opening itself: list_openings and get_opening_line give the',
    '  catalog line, so add the main line plus the important sidelines the game',
    '  never tested.',
    '- A mid-game lesson may start from a FEN copied from the game. validate_course',
    '  reports "custom position" for those, which is expected: it is the position',
    '  the game actually reached.'
  ];
}

/** Rules for a course with no source game: teach the theory instead of a replay. */
function theorySeedRules(): readonly string[] {
  return [
    'This course has no source game, so there is no played move list to replay.',
    'Teach the opening itself, from the catalog and from positions you check:',
    '- Read the course first with get_course: the opening line, the learner colour',
    '  and any description are all the context there is. When the description is',
    '  empty there is no game — do not invent a move order, a "played" blunder, or',
    '  a cp loss. Say in the lesson intro which plies are catalog theory.',
    '- Start from the catalog: get_opening_line for the main line and',
    '  list_openings for its named sidelines, then make that main line a lesson',
    '  mainline with steps at its real decisions.',
    '- Branch at those decisions. A variation starts from a position the lesson',
    '  reaches (`fromPly` = the ply the branch leaves from) and shows the engine',
    '  best move, the catalog continuation, or a named sideline; use `comment` for',
    '  what each side gains or loses. Cover the sidelines the mainline never tests',
    '  and the moves the learner is most likely to face.',
    '- Check claims with analyze_position: it returns the evaluation, best move and',
    '  main line for any FEN (and any SAN continuation), so write what a move was',
    '  worth instead of guessing, and quote the number when you call a move a',
    '  mistake or a blunder.',
    '- A mid-game lesson may start from a FEN the lesson reaches. validate_course',
    '  reports "custom position" for those, which is expected.'
  ];
}

/** Rules that apply however the course was seeded. */
function sharedRules(): readonly string[] {
  return [
    'Structure:',
    '- The course overview groups lessons under chapters (add_chapter). Each lesson',
    '  names its chapter with `chapter`; inside a chapter, lessons read in the order',
    '  they were added.',
    '- An opening course starts with a "history" chapter: fill it first with',
    '  informational lessons about how the opening got its name, its origins and how',
    '  it evolved. Include famous games that featured the opening, replaying each as',
    '  an interactive lesson.',
    '- `kind: "informational"` lessons are reading material: a `body` plus at least',
    '  one `citations` entry (title and http(s) url). Cite every factual claim.',
    '- Write moves in algebraic notation inside the body ("1. e4 d5 2. exd5 Nf6",',
    '  "3... Bg4"): the course draws each move with a piece icon and shows the',
    '  position on the board when a learner clicks it. Keep consecutive moves in',
    '  move order, and start a new paragraph to return to the main line after a',
    '  sideline. A bare square in prose ("the c5 bishop") stays plain text.',
    '- Italicise the title of a work — a paper, a book, a journal — with',
    '  *asterisks* in the body and in a citation `title`; the reading draws them in',
    '  italics. Follow a title in another language with an English translation in',
    '  parentheses: "*Sopra il giuoco degli Scacchi* (On the game of chess)".',
    '- A reading may set `anchor: { moves: [...] }` (and optional `startFen`) to',
    '  replay its move mentions against its own line instead of the course opening',
    '  — e.g. a famous game in the history chapter.',
    '- `kind: "interactive"` lessons are practised on the board. Keep the learner on',
    "  their colour; set lesson.side or a variation's side when a line is best",
    '  studied from the other side.',
    '- `kind: "practice"` lessons are question sets: fill them with add_quiz and',
    '  `lessonId`. Use them for tactics drills and "find the move" practice; the',
    '  lesson completes when every question is answered correctly.',
    '- `kind: "video"` lessons embed a video or stream: YouTube (watch, youtu.be,',
    '  live, or shorts URL), Twitch (`twitch.tv/<channel>` or',
    '  `twitch.tv/videos/<id>`), or Kick (`kick.com/<channel>` or',
    '  `kick.com/<channel>/videos/<id>`); give `provider`, `url`, and `channel`',
    "  (the channel or publisher name). Title a video lesson with the video's own",
    '  title — never prefix it with "Video:": the play icon already marks the kind,',
    '  and the app shows "YouTube · Chess School" (platform · channel) beside it.',
    '  Use videos for documentary or stream material about the opening.',
    '- Each lesson can end with a quiz: add_quiz with `lessonId`. A quiz without a',
    '  `lessonId` belongs to a chapter test; attach it with update_chapter and',
    '  `testQuizzes`.',
    '- Learners unlock material in order: a lesson once the one before it is',
    '  complete, a chapter test once the chapter lessons are complete, and the next',
    '  chapter once its test is passed.',
    'Citations:',
    '- Informational lessons cite in academic style: `author` as "Surname, Initial."',
    '  (organisations and "Wikipedia contributors" as named), `year`, and a `title`',
    '  carrying the full reference — work title, then journal, volume(issue) and',
    '  pages or the publisher and edition, e.g. "An investigation into the openings',
    '  used by top 100 chess players. International Journal of Performance Analysis',
    '  in Sport, 6(1), 149–160".',
    '- Read a source with read_url before citing it: it returns the page as clean',
    '  Markdown with its title, author, site, and publish date, so the citation',
    '  details and the claim you attribute come from the source itself.',
    '- Every `url` must open the source itself, not a search page or a dead landing',
    '  page: a journal article uses its DOI, a book its Open Library or Google Books',
    '  page, a game score chessgames.com. When the canonical page is paywalled or',
    '  blocks access, add an Internet Archive copy of that page and say so in the',
    '  title ("— publisher page archived by the Internet Archive (24 Aug 2024)").',
    '  Check each link resolves before adding it; drop a source with no working',
    '  link rather than cite a dead end.',
    '- Cite every factual claim, and attribute a specific point in the prose',
    '  ("as Schiller (2003, p. 33) notes").',
    'Quizzes:',
    '- Put a step at every ply where a real choice was made, with a hint and an',
    '  explanation that names the idea, not just the move.',
    '- A move quiz accepts a list of SAN moves: accept every move you would mark',
    '  correct. Any legal move the learner may try will be graded, so explain the',
    '  plausible-but-inferior tries in `feedbackByMove` (SAN -> text) instead of',
    '  writing a `wrongFeedback` that assumes one particular wrong move.',
    '- Wrong-answer feedback — `wrongFeedback`, the `feedbackByMove` texts and each',
    '  wrong option’s `feedback` — says only why the tried answer is wrong. It must',
    '  never name, quote or describe the correct answer: the learner is meant to find',
    '  it.',
    '- A choice quiz is a test, not a guessing game: the app shuffles its options',
    '  on every viewing, so their order gives nothing away. Make every option a',
    '  plausible answer of about the same length and shape — a longer, more',
    '  specific option reads as the right one — and give each wrong option its own',
    '  `feedback` saying why it is wrong.',
    '- Match the question to where it is answered. A lesson quiz (with `lessonId`,',
    '  including practice sets) may test recall or understanding (Bloom taxonomy',
    '  1–2): name the move, the rule, or the idea the lesson just taught. A course',
    '  test question (no `lessonId`, attached to a chapter with `testQuizzes`) must',
    '  test application (Bloom taxonomy 3): ask the learner to use the idea in a',
    '  position or decision the lesson did not spell out, not to repeat a fact.',
    '- Quiz `explanation` is shown after a correct answer.',
    'Finish with validate_course, fix what you agree with, and call publish_course.',
    'update_quiz replaces a question with the same id if a learner finds a problem.',
    'Lesson questions unlock after the learner completes the lesson; practice questions are',
    'open immediately.',
    'Use only the course endpoint; it cannot move pieces in a live game.'
  ];
}
