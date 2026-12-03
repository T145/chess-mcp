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
    '- Set lesson.history for the History tab and course history with',
    '  set_course_history. Keep the learner on their colour; set lesson.side or a',
    "  variation's side when a line is best studied from the other side.",
    'Quizzes:',
    '- Put a step at every ply where a real choice was made, with a hint and an',
    '  explanation that names the idea, not just the move.',
    '- A move quiz accepts a list of SAN moves: accept every move you would mark',
    '  correct. Any legal move the learner may try will be graded, so explain the',
    '  plausible-but-inferior tries in `feedbackByMove` (SAN -> text) instead of',
    '  writing a `wrongFeedback` that assumes one particular wrong move.',
    '- For choice quizzes give each wrong option its own `feedback`.',
    '- Quiz `explanation` is shown after a correct answer.',
    'Finish with validate_course, fix what you agree with, and call publish_course.',
    'update_quiz replaces a question with the same id if a learner finds a problem.',
    'Lesson questions unlock after the learner completes its steps.',
    'Use only the course endpoint; it cannot move pieces in a live game.'
  ];
}
