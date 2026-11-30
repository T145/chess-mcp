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
    'Call get_opening_line for the opening line, then add_lesson for each lesson',
    '(mainline moves, prompted steps, optional variations). Set lesson.side or a',
    "variation's side when that line is best learned from the other colour.",
    'Add lesson.history for the History tab, and course history with',
    'set_course_history. Add move and choice quizzes with add_quiz, run',
    'validate_course, and finish with publish_course.',
    'Quiz `explanation` is shown after a correct answer. Use quiz `wrongFeedback`',
    "(and a `feedback` string on each wrong choice option) to explain incorrect",
    'answers. Lesson questions unlock after the learner completes its steps.',
    'Use only the course endpoint; it cannot move pieces in a live game.'
  ].join('\n');
}
