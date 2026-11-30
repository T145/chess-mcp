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
 */
export function courseAuthorPrompt(
  origin: string,
  courseId: string,
  token: string,
  title: string,
  context?: string
): string {
  const trimmedContext = context?.trim() ?? '';
  return [
    `Use the chess course MCP server at ${origin}/mcp/courses.`,
    `Author course ${courseId} ("${title}") with the author token ${token}.`,
    ...(trimmedContext.length > 0
      ? ['', 'Use this context for the course:', trimmedContext, '']
      : []),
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
    '  the game actually reached.',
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
  ].join('\n');
}
