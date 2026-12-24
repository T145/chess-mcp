import { Chess, DEFAULT_POSITION } from 'chess.js';

import { UserError } from '../errors.js';
import type {
  Chapter,
  ChoiceQuiz,
  ChoiceQuizOption,
  Citation,
  Course,
  CourseOpening,
  CourseSnapshot,
  CourseStatus,
  InformationalLesson,
  InteractiveLesson,
  Lesson,
  LessonStep,
  LessonVariation,
  MoveQuiz,
  PracticeLesson,
  QuizItem,
  ReadingAnchor,
  VideoLesson,
  VideoProvider
} from '../shared/course.js';
import { ID_PATTERN, isRecord } from '../shared/guards.js';
import { parseAlgebraic } from '../shared/moves.js';
import { isStandardStart } from '../shared/openings.js';
import type { Color } from '../shared/protocol.js';
import { isVideoProvider, parseVideoUrl } from '../shared/video.js';

/** Hard caps: agent-authored content is untrusted, so every collection is bounded. */
const MAX_CHAPTERS = 20;
const MAX_LESSONS = 50;
const MAX_QUIZZES = 200;
const MAX_STEPS = 100;
const MAX_VARIATIONS = 20;
const MAX_CITATIONS = 12;
/** A famous-game lesson replays a whole game; club games run past 60 plies. */
const MAX_MOVES = 120;
const MAX_EXPECTED = 10;
const MAX_ACCEPTED = 10;
const MAX_FEEDBACK_MOVES = 10;
const MAX_OPTIONS = 8;
const MIN_OPTIONS = 2;

const MAX_TITLE = 120;
const MAX_DESCRIPTION = 4_000;
const MAX_TEXT = 2_000;
const MAX_BODY = 20_000;
const MAX_HINT = 500;
const MAX_COMMENT = 1_000;
const MAX_OPTION_TEXT = 500;
const MAX_SAN = 16;
const MAX_ECO = 8;
const MAX_NAME = 160;
const MAX_URL = 500;
const MAX_YEAR = 32;

/** Strip control characters (keeping newlines and tabs) so text renders predictably. */
function stripControlChars(value: string): string {
  let output = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      output += char;
    }
  }
  return output;
}

function cleanText(value: unknown, label: string, max: number, required = false): string {
  if (typeof value !== 'string') {
    throw new UserError(`${label} must be a string.`);
  }
  const cleaned = stripControlChars(value).replaceAll(/\r\n?/gu, '\n').trim().slice(0, max);
  if (required && cleaned.length === 0) {
    throw new UserError(`${label} must not be empty.`);
  }
  return cleaned;
}

function optionalText(value: unknown, label: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  const cleaned = cleanText(value, label, max);
  return cleaned.length > 0 ? cleaned : undefined;
}

function readIdentifier(value: unknown, label: string): string {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    throw new UserError(`${label} must match ${ID_PATTERN}.`);
  }
  return value;
}

function readArray(value: unknown, label: string, max: number, min = 0): unknown[] {
  if (!Array.isArray(value)) throw new UserError(`${label} must be an array.`);
  if (value.length < min || value.length > max) {
    throw new UserError(`${label} must contain between ${min} and ${max} entries.`);
  }
  return value;
}

function readFen(value: unknown, label: string): string {
  const fen = cleanText(value, label, 120, true);
  try {
    return new Chess(fen).fen();
  } catch {
    throw new UserError(`${label} is not a valid FEN.`);
  }
}

interface ReplayedLine {
  readonly moves: readonly string[];
  /** fens[i] is the position after i moves; fens[0] is the start position. */
  readonly fens: readonly string[];
}

function replayLine(startFen: string, input: unknown, label: string): ReplayedLine {
  const raw = readArray(input, `${label} moves`, MAX_MOVES);
  if (raw.length === 0) throw new UserError(`${label} must contain at least one move.`);

  const moves: string[] = [];
  const fens = [new Chess(startFen).fen()];

  raw.forEach((entry, index) => {
    const san = cleanText(entry, `${label} move ${index + 1}`, MAX_SAN, true);
    const currentFen = fens.at(-1) ?? startFen;
    const played = parseAlgebraic(currentFen, san, `${label} move ${index + 1}`);
    moves.push(played.san);
    fens.push(played.fen);
  });

  return { moves, fens };
}

/** Validate one candidate move without disturbing the caller's position. */
function normalizeSan(fen: string, input: unknown, label: string): string {
  const san = cleanText(input, label, MAX_SAN, true);
  return parseAlgebraic(fen, san, label).san;
}

function normalizeOpening(input: unknown): CourseOpening | null {
  if (input === undefined || input === null) return null;
  if (!isRecord(input)) throw new UserError('opening must be an object or null.');

  const eco = cleanText(input.eco, 'opening.eco', MAX_ECO, true);
  const name = cleanText(input.name, 'opening.name', MAX_NAME, true);
  const line = replayLine(DEFAULT_POSITION, input.moves, 'opening');
  if (!isStandardStart(line.fens[0] ?? DEFAULT_POSITION)) {
    throw new UserError('opening.moves must start from the standard position.');
  }
  return { eco, name, moves: line.moves };
}

function normalizeStep(
  input: unknown,
  index: number,
  line: ReplayedLine,
  seenPlies: Set<number>
): LessonStep {
  if (!isRecord(input)) throw new UserError(`lesson.steps[${index}] must be an object.`);

  const ply = input.ply;
  if (typeof ply !== 'number' || !Number.isInteger(ply) || ply < 1 || ply > line.moves.length) {
    throw new UserError(
      `lesson.steps[${index}].ply must be an integer from 1 to ${line.moves.length}.`
    );
  }
  if (seenPlies.has(ply)) {
    throw new UserError(`lesson.steps has more than one entry for ply ${ply}.`);
  }
  seenPlies.add(ply);

  const fen = line.fens[ply - 1];
  const mainline = line.moves[ply - 1];
  if (!fen || !mainline) throw new UserError(`lesson.steps[${index}] points at an empty ply.`);

  const expectedInput = input.expected;
  const expectedRaw =
    expectedInput === undefined || expectedInput === null
      ? [mainline]
      : readArray(expectedInput, `lesson.steps[${index}].expected`, MAX_EXPECTED, 1);
  const expected = expectedRaw.map((move, moveIndex) =>
    normalizeSan(fen, move, `lesson.steps[${index}].expected[${moveIndex}]`)
  );

  const hint = optionalText(input.hint, `lesson.steps[${index}].hint`, MAX_HINT);
  const explanation = optionalText(
    input.explanation,
    `lesson.steps[${index}].explanation`,
    MAX_TEXT
  );

  return {
    ply,
    prompt: cleanText(input.prompt, `lesson.steps[${index}].prompt`, MAX_TEXT, true),
    expected,
    ...(hint === undefined ? {} : { hint }),
    ...(explanation === undefined ? {} : { explanation })
  };
}

function normalizeVariation(input: unknown, index: number, line: ReplayedLine): LessonVariation {
  if (!isRecord(input)) throw new UserError(`lesson.variations[${index}] must be an object.`);

  const fromPly = input.fromPly;
  if (
    typeof fromPly !== 'number' ||
    !Number.isInteger(fromPly) ||
    fromPly < 0 ||
    fromPly > line.moves.length
  ) {
    throw new UserError(
      `lesson.variations[${index}].fromPly must be an integer from 0 to ${line.moves.length}.`
    );
  }

  const fen = line.fens[fromPly];
  if (!fen) throw new UserError(`lesson.variations[${index}].fromPly points at an empty ply.`);

  const branch = replayLine(fen, input.moves, `lesson.variations[${index}]`);
  const comment = optionalText(input.comment, `lesson.variations[${index}].comment`, MAX_COMMENT);
  const side = input.side === undefined || input.side === null ? undefined : readColor(input.side);

  return {
    id: readIdentifier(input.id, `lesson.variations[${index}].id`),
    title: cleanText(input.title, `lesson.variations[${index}].title`, MAX_TITLE, true),
    fromPly,
    moves: branch.moves,
    ...(comment === undefined ? {} : { comment }),
    ...(side === undefined ? {} : { side })
  };
}

/** Shared lesson fields: everything but the kind-specific content. */
function lessonBase(input: Readonly<Record<string, unknown>>): {
  id: string;
  title: string;
  intro?: string;
  chapter?: string;
} {
  const intro = optionalText(input.intro, 'lesson.intro', MAX_DESCRIPTION);
  const chapter =
    input.chapter === undefined || input.chapter === null
      ? undefined
      : readIdentifier(input.chapter, 'lesson.chapter');
  return {
    id: readIdentifier(input.id, 'lesson.id'),
    title: cleanText(input.title, 'lesson.title', MAX_TITLE, true),
    ...(intro === undefined ? {} : { intro }),
    ...(chapter === undefined ? {} : { chapter })
  };
}

function normalizeInteractiveLesson(input: Readonly<Record<string, unknown>>): InteractiveLesson {
  const base = lessonBase(input);
  const startFen = readFen(input.startFen, 'lesson.startFen');
  const line = replayLine(startFen, input.moves, 'lesson');

  const seenPlies = new Set<number>();
  const steps = readArray(input.steps, 'lesson.steps', MAX_STEPS).map((step, index) =>
    normalizeStep(step, index, line, seenPlies)
  );

  const variations =
    input.variations === undefined || input.variations === null
      ? []
      : readArray(input.variations, 'lesson.variations', MAX_VARIATIONS).map((variation, index) =>
          normalizeVariation(variation, index, line)
        );

  const ids = new Set<string>();
  for (const variation of variations) {
    if (ids.has(variation.id)) {
      throw new UserError(`lesson.variations has a duplicate id "${variation.id}".`);
    }
    ids.add(variation.id);
  }

  const side = input.side === undefined || input.side === null ? undefined : readColor(input.side);

  return {
    ...base,
    kind: 'interactive',
    startFen,
    moves: line.moves,
    steps,
    ...(variations.length > 0 ? { variations } : {}),
    ...(side === undefined ? {} : { side })
  };
}

function normalizeCitation(input: unknown, index: number): Citation {
  const label = `lesson.citations[${index}]`;
  if (!isRecord(input)) throw new UserError(`${label} must be an object.`);

  const title = cleanText(input.title, `${label}.title`, MAX_NAME, true);
  const url = cleanText(input.url, `${label}.url`, MAX_URL, true);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UserError(`${label}.url must be an absolute http(s) URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UserError(`${label}.url must be an absolute http(s) URL.`);
  }

  const author = optionalText(input.author, `${label}.author`, MAX_NAME);
  const year = optionalText(input.year, `${label}.year`, MAX_YEAR);
  return {
    title,
    url,
    ...(author === undefined ? {} : { author }),
    ...(year === undefined ? {} : { year })
  };
}

function normalizeReadingAnchor(input: unknown): ReadingAnchor {
  if (!isRecord(input)) throw new UserError('lesson.anchor must be an object.');
  const startFen = readFen(input.startFen ?? DEFAULT_POSITION, 'lesson.anchor.startFen');
  const line = replayLine(startFen, input.moves, 'lesson.anchor');
  return { startFen, moves: line.moves };
}

function normalizeInformationalLesson(
  input: Readonly<Record<string, unknown>>
): InformationalLesson {
  const base = lessonBase(input);
  const body = cleanText(input.body, 'lesson.body', MAX_BODY, true);
  // Claims are checkable: an informational lesson without a source is rejected
  // rather than published as unsupported prose.
  const citations = readArray(input.citations, 'lesson.citations', MAX_CITATIONS, 1).map(
    (citation, index) => normalizeCitation(citation, index)
  );
  const anchor =
    input.anchor === undefined || input.anchor === null
      ? undefined
      : normalizeReadingAnchor(input.anchor);
  return {
    ...base,
    kind: 'informational',
    body,
    citations,
    ...(anchor === undefined ? {} : { anchor })
  };
}

function normalizePracticeLesson(input: Readonly<Record<string, unknown>>): PracticeLesson {
  return { ...lessonBase(input), kind: 'practice' };
}

function readVideoProvider(value: unknown): VideoProvider {
  if (!isVideoProvider(value)) {
    throw new UserError('lesson.provider must be "youtube", "twitch", or "kick".');
  }
  return value;
}

function normalizeVideoLesson(input: Readonly<Record<string, unknown>>): VideoLesson {
  const base = lessonBase(input);
  const provider = readVideoProvider(input.provider);
  const pasted = cleanText(input.url, 'lesson.url', MAX_URL, true);
  const source = parseVideoUrl(provider, pasted);
  if (!source) {
    throw new UserError(
      'lesson.url must name a video on lesson.provider: a YouTube video, a Twitch channel or ' +
        'video, or a Kick channel or video.'
    );
  }
  const channel = optionalText(input.channel, 'lesson.channel', MAX_NAME);
  return {
    ...base,
    kind: 'video',
    provider,
    url: source.url,
    ...(channel === undefined ? {} : { channel })
  };
}

export function normalizeLesson(input: unknown): Lesson {
  if (!isRecord(input)) throw new UserError('lesson must be an object.');

  // Stored courses written before lesson kinds existed are interactive.
  const kind = input.kind ?? 'interactive';
  switch (kind) {
    case 'interactive':
      return normalizeInteractiveLesson(input);
    case 'informational':
      return normalizeInformationalLesson(input);
    case 'practice':
      return normalizePracticeLesson(input);
    case 'video':
      return normalizeVideoLesson(input);
    default:
      throw new UserError(
        'lesson.kind must be "interactive", "informational", "practice", or "video".'
      );
  }
}

export function normalizeChapter(input: unknown, label = 'chapter'): Chapter {
  if (!isRecord(input)) throw new UserError(`${label} must be an object.`);

  const testRaw =
    input.testQuizzes === undefined || input.testQuizzes === null
      ? []
      : readArray(input.testQuizzes, `${label}.testQuizzes`, MAX_QUIZZES);
  const testQuizzes = testRaw.map((quizId, index) =>
    readIdentifier(quizId, `${label}.testQuizzes[${index}]`)
  );

  return {
    id: readIdentifier(input.id, `${label}.id`),
    title: cleanText(input.title, `${label}.title`, MAX_TITLE, true),
    testQuizzes
  };
}

interface QuizBaseFields {
  readonly id: string;
  readonly prompt: string;
  readonly lessonId?: string;
  readonly explanation?: string;
  readonly wrongFeedback?: string;
}

function quizBase(input: Readonly<Record<string, unknown>>): QuizBaseFields {
  const lessonId =
    input.lessonId !== undefined && input.lessonId !== null
      ? readIdentifier(input.lessonId, 'quiz.lessonId')
      : undefined;
  const explanation = optionalText(input.explanation, 'quiz.explanation', MAX_TEXT);
  const wrongFeedback = optionalText(input.wrongFeedback, 'quiz.wrongFeedback', MAX_TEXT);

  return {
    id: readIdentifier(input.id, 'quiz.id'),
    prompt: cleanText(input.prompt, 'quiz.prompt', MAX_TEXT, true),
    ...(lessonId === undefined ? {} : { lessonId }),
    ...(explanation === undefined ? {} : { explanation }),
    ...(wrongFeedback === undefined ? {} : { wrongFeedback })
  };
}

function normalizeMoveQuiz(
  input: Readonly<Record<string, unknown>>,
  base: Readonly<QuizBaseFields>
): MoveQuiz {
  const fen = readFen(input.fen, 'quiz.fen');
  const acceptedRaw = readArray(input.accepted, 'quiz.accepted', MAX_ACCEPTED, 1);
  const accepted = acceptedRaw.map((move, index) =>
    normalizeSan(fen, move, `quiz.accepted[${index}]`)
  );
  const feedbackByMove = normalizeMoveFeedback(fen, input.feedbackByMove);
  return {
    ...base,
    kind: 'move',
    fen,
    accepted,
    ...(feedbackByMove === undefined ? {} : { feedbackByMove })
  };
}

/**
 * Per-move feedback for a move quiz. Keys are moves the learner might try, so
 * they are validated against the quiz FEN and stored as canonical SAN: the
 * grader looks them up by the SAN it computed from the board, not by the raw
 * string the author typed.
 */
function normalizeMoveFeedback(fen: string, input: unknown): Record<string, string> | undefined {
  if (input === undefined || input === null) return undefined;
  if (!isRecord(input)) {
    throw new UserError('quiz.feedbackByMove must be an object keyed by a SAN move.');
  }
  const entries = Object.entries(input);
  if (entries.length === 0) return undefined;
  if (entries.length > MAX_FEEDBACK_MOVES) {
    throw new UserError(`quiz.feedbackByMove must contain at most ${MAX_FEEDBACK_MOVES} entries.`);
  }

  const feedback: Record<string, string> = {};
  for (const [move, text] of entries) {
    const san = normalizeSan(fen, move, `quiz.feedbackByMove key "${move}"`);
    if (san in feedback) {
      throw new UserError(`quiz.feedbackByMove has more than one entry for ${san}.`);
    }
    feedback[san] = cleanText(text, `quiz.feedbackByMove["${san}"]`, MAX_TEXT, true);
  }
  return feedback;
}

function normalizeChoiceQuiz(
  input: Readonly<Record<string, unknown>>,
  base: Readonly<QuizBaseFields>
): ChoiceQuiz {
  const optionsRaw = readArray(input.options, 'quiz.options', MAX_OPTIONS, MIN_OPTIONS);
  const ids = new Set<string>();
  const options = optionsRaw.map((option, index): ChoiceQuizOption => {
    if (!isRecord(option)) throw new UserError(`quiz.options[${index}] must be an object.`);
    const id = readIdentifier(option.id, `quiz.options[${index}].id`);
    if (ids.has(id)) throw new UserError(`quiz.options has a duplicate id "${id}".`);
    ids.add(id);
    const feedback = optionalText(option.feedback, `quiz.options[${index}].feedback`, MAX_TEXT);
    const text = cleanText(option.text, `quiz.options[${index}].text`, MAX_OPTION_TEXT, true);
    const cleaned: ChoiceQuizOption =
      feedback === undefined ? { id, text } : { id, text, feedback };
    return cleaned;
  });

  const answerId = readIdentifier(input.answerId, 'quiz.answerId');
  if (!ids.has(answerId)) throw new UserError(`quiz.answerId "${answerId}" is not an option.`);

  return { ...base, kind: 'choice', options, answerId };
}

export function normalizeQuiz(input: unknown): QuizItem {
  if (!isRecord(input)) throw new UserError('quiz must be an object.');

  const base = quizBase(input);
  if (input.kind === 'move') return normalizeMoveQuiz(input, base);
  if (input.kind === 'choice') return normalizeChoiceQuiz(input, base);
  throw new UserError('quiz.kind must be "move" or "choice".');
}

function readColor(value: unknown): Color {
  if (value !== 'white' && value !== 'black') {
    throw new UserError('course.side must be "white" or "black".');
  }
  return value;
}

/** Course authors are people, models, or nobody ("open"); never a game bot. */
function readSeatKind(value: unknown): 'human' | 'llm' | 'open' {
  if (value !== 'human' && value !== 'llm' && value !== 'open') {
    throw new UserError('course.author.kind must be "human", "llm", or "open".');
  }
  return value;
}

function readStatus(value: unknown): CourseStatus {
  if (value !== 'draft' && value !== 'ready') {
    throw new UserError('course.status must be "draft" or "ready".');
  }
  return value;
}

function readTimestamp(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new UserError(`${label} must be a positive timestamp.`);
  }
  return value;
}

/**
 * Why `chapter.testQuizzes` cannot stand as it is: every id must name a quiz,
 * appear once, belong to no lesson, and be no other chapter's test question.
 */
export function chapterTestProblem(
  course: Readonly<Pick<Course, 'chapters' | 'quizzes'>>,
  chapter: Readonly<Chapter>
): string | null {
  const seen = new Set<string>();
  for (const quizId of chapter.testQuizzes) {
    if (seen.has(quizId)) {
      return `Chapter "${chapter.id}" test lists quiz "${quizId}" more than once.`;
    }
    seen.add(quizId);
    const quiz = course.quizzes.find((candidate) => candidate.id === quizId);
    if (!quiz) return `Chapter "${chapter.id}" test refers to unknown quiz "${quizId}".`;
    if (quiz.lessonId !== undefined) {
      return `Quiz "${quizId}" ends lesson "${quiz.lessonId}", so it cannot also be a chapter test.`;
    }
    const owner = course.chapters.find(
      (candidate) => candidate.id !== chapter.id && candidate.testQuizzes.includes(quizId)
    );
    if (owner) return `Quiz "${quizId}" is already in the test for chapter "${owner.id}".`;
  }
  return null;
}

/** Validate and normalize a complete course object (used for disk and API input). */
export function normalizeCourse(input: unknown): Course {
  if (!isRecord(input)) throw new UserError('course must be an object.');
  if (!isRecord(input.author)) throw new UserError('course.author must be an object.');

  const lessonIds = new Set<string>();
  const lessons = readArray(input.lessons, 'course.lessons', MAX_LESSONS).map((lessonInput) => {
    const lesson = normalizeLesson(lessonInput);
    if (lessonIds.has(lesson.id)) {
      throw new UserError(`course.lessons has a duplicate id "${lesson.id}".`);
    }
    lessonIds.add(lesson.id);
    return lesson;
  });

  const chapterIds = new Set<string>();
  const chaptersRaw = readArray(input.chapters ?? [], 'course.chapters', MAX_CHAPTERS);
  const chapters = chaptersRaw.map((chapterInput, index) => {
    const chapter = normalizeChapter(chapterInput, `course.chapters[${index}]`);
    if (chapterIds.has(chapter.id)) {
      throw new UserError(`course.chapters has a duplicate id "${chapter.id}".`);
    }
    chapterIds.add(chapter.id);
    return chapter;
  });

  const quizIds = new Set<string>();
  const quizzes = readArray(input.quizzes, 'course.quizzes', MAX_QUIZZES).map((quizInput) => {
    const quiz = normalizeQuiz(quizInput);
    if (quizIds.has(quiz.id)) {
      throw new UserError(`course.quizzes has a duplicate id "${quiz.id}".`);
    }
    quizIds.add(quiz.id);
    return quiz;
  });

  for (const lesson of lessons) {
    if (lesson.chapter !== undefined && !chapterIds.has(lesson.chapter)) {
      throw new UserError(`Lesson "${lesson.id}" refers to unknown chapter "${lesson.chapter}".`);
    }
  }

  for (const quiz of quizzes) {
    if (quiz.lessonId && !lessonIds.has(quiz.lessonId)) {
      throw new UserError(`Quiz "${quiz.id}" refers to unknown lesson "${quiz.lessonId}".`);
    }
  }

  for (const chapter of chapters) {
    const problem = chapterTestProblem({ chapters, quizzes }, chapter);
    if (problem) throw new UserError(problem);
  }

  const description = optionalText(input.description, 'course.description', MAX_DESCRIPTION);

  return {
    id: readIdentifier(input.id, 'course.id'),
    title: cleanText(input.title, 'course.title', MAX_TITLE, true),
    side: readColor(input.side),
    status: readStatus(input.status),
    author: {
      kind: readSeatKind(input.author.kind),
      name: cleanText(input.author.name, 'course.author.name', 40, true)
    },
    opening: normalizeOpening(input.opening),
    chapters,
    lessons,
    quizzes,
    createdAt: readTimestamp(input.createdAt, 'course.createdAt'),
    updatedAt: readTimestamp(input.updatedAt, 'course.updatedAt'),
    ...(description === undefined ? {} : { description })
  };
}

/** Validate a course snapshot read from disk; null means "skip this file". */
export function parseCourseSnapshot(value: unknown): CourseSnapshot | null {
  if (!isRecord(value) || value.version !== 1) return null;
  if (typeof value.authorTokenHash !== 'string' || value.authorTokenHash.length === 0) return null;
  try {
    return {
      version: 1,
      course: normalizeCourse(value.course),
      authorTokenHash: value.authorTokenHash
    };
  } catch {
    return null;
  }
}

function moverAt(fen: string): Color {
  return new Chess(fen).turn() === 'w' ? 'white' : 'black';
}

/** Does `text` name `san` as a standalone move ("7.Bc4", "Nxc6", "O-O")? */
function namesSanMove(text: string, san: string): boolean {
  const escaped = san.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(text);
}

/**
 * Why a quiz's wrong-answer feedback gives the answer away. The learner is meant
 * to find the right answer, so feedback for a wrong one says only why that try
 * falls short. These are heuristics — a move quiz naming an accepted SAN, a
 * choice quiz repeating the correct option's text — so a warning asks for the
 * text to be re-read rather than proving a leak.
 */
function answerGivingWarnings(quiz: Readonly<QuizItem>): string[] {
  const warnings: string[] = [];
  const texts: { label: string; text: string }[] = [];
  if (quiz.wrongFeedback !== undefined) {
    texts.push({ label: 'wrongFeedback', text: quiz.wrongFeedback });
  }

  if (quiz.kind === 'move') {
    for (const [move, text] of Object.entries(quiz.feedbackByMove ?? {})) {
      texts.push({ label: `move ${move}`, text });
    }
    for (const { label, text } of texts) {
      const named = quiz.accepted.filter((accepted) => namesSanMove(text, accepted));
      if (named.length > 0) {
        warnings.push(
          `Quiz "${quiz.id}" gives the answer away: the feedback for ${label} names ${named.join(', ')}.`
        );
      }
    }
    return warnings;
  }

  const correct = quiz.options.find((option) => option.id === quiz.answerId);
  const correctText = correct?.text.trim().toLowerCase() ?? '';
  if (correctText.length === 0) return warnings;
  for (const option of quiz.options) {
    if (option.id === quiz.answerId || option.feedback === undefined) continue;
    texts.push({ label: `option "${option.id}"`, text: option.feedback });
  }
  for (const { label, text } of texts) {
    if (text.toLowerCase().includes(correctText)) {
      warnings.push(
        `Quiz "${quiz.id}" gives the answer away: the feedback for ${label} repeats the correct option.`
      );
    }
  }
  return warnings;
}

/**
 * Non-fatal checks surfaced by the course MCP tool. Anything fatal (illegal SAN,
 * bad FEN, duplicate ids) is rejected when the content is added instead.
 */
export function courseWarnings(course: Readonly<Course>): string[] {
  const warnings: string[] = [];
  if (course.lessons.length === 0) warnings.push('The course has no lessons yet.');
  if (course.quizzes.length === 0) warnings.push('The course has no quiz questions yet.');

  const lessonIds = new Set(course.lessons.map((lesson) => lesson.id));

  for (const lesson of course.lessons) {
    if (lesson.kind === 'informational') continue;
    if (lesson.kind === 'video') {
      if (lesson.channel === undefined) {
        warnings.push(`Video lesson "${lesson.title}" has no channel attribution.`);
      }
      continue;
    }
    if (lesson.kind === 'practice') {
      if (!course.quizzes.some((quiz) => quiz.lessonId === lesson.id)) {
        warnings.push(`Practice lesson "${lesson.title}" has no questions to train.`);
      }
      continue;
    }

    if (lesson.steps.length === 0) {
      warnings.push(`Lesson "${lesson.title}" has no steps, so nothing prompts the learner.`);
    }
    if (!isStandardStart(lesson.startFen)) {
      warnings.push(`Lesson "${lesson.title}" starts from a custom position.`);
    }

    const chess = new Chess(lesson.startFen);
    const positions = [chess.fen()];
    for (const move of lesson.moves) {
      chess.move(move);
      positions.push(chess.fen());
    }

    const learnerSide = lesson.side ?? course.side;
    for (const step of lesson.steps) {
      const fen = positions[step.ply - 1];
      if (fen && moverAt(fen) !== learnerSide) {
        warnings.push(
          `Lesson "${lesson.title}" step at ply ${step.ply} asks about ${moverAt(fen)}'s move, ` +
            `but this lesson is learned from ${learnerSide}'s side.`
        );
      }
    }
  }

  // Chapters are opt-in: a course authored before them warns about nothing here.
  if (course.chapters.length > 0) {
    for (const chapter of course.chapters) {
      if (!course.lessons.some((lesson) => lesson.chapter === chapter.id)) {
        warnings.push(`Chapter "${chapter.title}" has no lessons.`);
      }
      if (chapter.testQuizzes.length === 0) {
        warnings.push(`Chapter "${chapter.title}" has no test.`);
      }
    }
    for (const lesson of course.lessons) {
      if (lesson.chapter === undefined) {
        warnings.push(`Lesson "${lesson.title}" is not in a chapter.`);
      }
    }
  }

  for (const quiz of course.quizzes) {
    if (quiz.lessonId && !lessonIds.has(quiz.lessonId)) {
      warnings.push(`Quiz "${quiz.id}" refers to a missing lesson.`);
    }
    if (!quiz.explanation) {
      warnings.push(`Quiz "${quiz.id}" has no explanation.`);
    }
    warnings.push(...answerGivingWarnings(quiz));
  }

  return warnings;
}
