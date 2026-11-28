/**
 * Course types are standalone (no import from protocol.ts) because protocol.ts
 * imports the WebSocket course messages below. The literal unions are
 * structurally identical to `Color`/`SeatKind`, so values pass between the two
 * modules without assertions.
 */
export type CourseColor = 'white' | 'black';
export type CourseAuthorKind = 'human' | 'llm' | 'open';

export type CourseStatus = 'draft' | 'ready';

export interface CourseAuthor {
  kind: CourseAuthorKind;
  name: string;
}

/** The opening a course is built around; `moves` is the full SAN line. */
export interface CourseOpening {
  eco: string;
  name: string;
  moves: string[];
}

/**
 * A prompt attached to one ply of a lesson's mainline. `expected` holds every
 * accepted SAN move at that point (usually just the mainline move), so a learner
 * can be corrected without committing the move to the course state.
 */
export interface LessonStep {
  /** 1-based ply whose position the learner is asked about. */
  ply: number;
  prompt: string;
  hint?: string;
  explanation?: string;
  expected: string[];
}

/** A side branch shown from a ply of the mainline (a "variation"). */
export interface LessonVariation {
  id: string;
  title: string;
  /** 0 = the lesson's start position; otherwise the ply the branch leaves from. */
  fromPly: number;
  moves: string[];
  comment?: string;
  /** Optional perspective override, e.g. a White side line in a Black course. */
  side?: CourseColor;
}

export interface Lesson {
  id: string;
  title: string;
  intro?: string;
  /** Historical context for the History tab. */
  history?: string;
  startFen: string;
  /** Mainline SAN moves from `startFen`; coach and learner alternate. */
  moves: string[];
  steps: LessonStep[];
  variations?: LessonVariation[];
  /** Optional perspective override for this lesson; defaults to the course side. */
  side?: CourseColor;
}

interface QuizBase {
  id: string;
  prompt: string;
  /** Explanation shown after a correct answer. */
  explanation?: string;
  /**
   * Feedback shown after an incorrect answer. Choice options can override it
   * with their own `feedback`.
   */
  wrongFeedback?: string;
  /** Links a quiz item back to the lesson it tests, when applicable. */
  lessonId?: string;
}

/** "Find the move in this position", graded against `accepted` SAN moves. */
export interface MoveQuiz extends QuizBase {
  kind: 'move';
  fen: string;
  accepted: string[];
}

export interface ChoiceQuizOption {
  id: string;
  text: string;
  /** Feedback shown when the learner picks this option (usually a wrong one). */
  feedback?: string;
}

/** A multiple-choice question; `answerId` must be one of the option ids. */
export interface ChoiceQuiz extends QuizBase {
  kind: 'choice';
  options: ChoiceQuizOption[];
  answerId: string;
}

export type QuizItem = MoveQuiz | ChoiceQuiz;

export interface Course {
  id: string;
  title: string;
  description?: string;
  /** Historical context for the whole course, shown in the History tab. */
  history?: string;
  /** The colour the learner plays. */
  side: CourseColor;
  opening: CourseOpening | null;
  author: CourseAuthor;
  status: CourseStatus;
  lessons: Lesson[];
  quizzes: QuizItem[];
  createdAt: number;
  updatedAt: number;
}

/** What the web app and course MCP tools may read. Never contains the token. */
export type PublicCourse = Course;

/**
 * On-disk form of a course. The author token hash lets the same agent keep
 * editing a course after a restart, exactly like a seat token on a game.
 */
export interface CourseSnapshot {
  version: 1;
  course: Course;
  authorTokenHash: string;
}

export interface QuizAttemptSummary {
  attempts: number;
  correct: number;
}

/** Per-learner progress. `completed` keys are `${lessonId}:${ply}`. */
export interface CourseProgress {
  courseId: string;
  learnerId: string;
  completed: string[];
  quiz: Record<string, QuizAttemptSummary>;
  updatedAt: number;
}

/** SAN/UCI string, or a from/to object, matching the game API's MoveInput. */
export type CourseMoveInput =
  | string
  | {
      from: string;
      to: string;
      promotion?: 'q' | 'r' | 'b' | 'n';
    };

export interface CreateCourseRequest {
  name: string;
  /**
   * The colour the learner plays. Omitted means the opening's main perspective
   * (or White for a free-form course).
   */
  side?: CourseColor;
  title?: string;
  description?: string;
  history?: string;
  /** Selected from the catalog; the server replays it before storing. */
  opening?: CourseOpening | null;
}

export interface CreateCourseResponse {
  course: PublicCourse;
  token: string;
}

export interface CourseListResponse {
  courses: PublicCourse[];
  /** Present when the request includes a learnerId; only non-empty progress. */
  progress?: Record<string, CourseProgress>;
}

export interface CourseResponse {
  course: PublicCourse;
}

export interface CourseProgressResponse {
  progress: CourseProgress;
}

export interface StepAttemptRequest {
  learnerId: string;
  /** The step's 1-based ply (the move about to be played). */
  ply: number;
  move: CourseMoveInput;
}

export interface StepAttemptResult {
  accepted: boolean;
  /** Canonical SAN of the attempt, or null when it could not be parsed. */
  playedSan: string | null;
  expected: string[];
  explanation?: string;
  hint?: string;
  progress: CourseProgress;
}

export interface QuizAnswerRequest {
  learnerId: string;
  /** Option id for choice quizzes; SAN/UCI/from-to for move quizzes. */
  answer: CourseMoveInput;
}

export interface QuizAnswerResult {
  correct: boolean;
  correctAnswer: string;
  /** Explanation for a correct answer. */
  explanation?: string;
  /** Custom feedback for an incorrect answer, when the author provided it. */
  feedback?: string;
  progress: CourseProgress;
}

export interface PublishCourseRequest {
  token: string;
}

