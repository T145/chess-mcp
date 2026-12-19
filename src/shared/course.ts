/**
 * Course types are standalone (no import from protocol.ts) because protocol.ts
 * imports the WebSocket course messages below. The literal unions are
 * structurally identical to `Color`/`SeatKind`, so values pass between the two
 * modules without assertions.
 */
export type CourseColor = 'white' | 'black';
type CourseAuthorKind = 'human' | 'llm' | 'open';

export type CourseStatus = 'draft' | 'ready';

interface CourseAuthor {
  readonly kind: CourseAuthorKind;
  readonly name: string;
}

/** The opening a course is built around; `moves` is the full SAN line. */
export interface CourseOpening {
  readonly eco: string;
  readonly name: string;
  readonly moves: readonly string[];
}

/**
 * A prompt attached to one ply of a lesson's mainline. `expected` holds every
 * accepted SAN move at that point (usually just the mainline move), so a learner
 * can be corrected without committing the move to the course state.
 */
export interface LessonStep {
  /** 1-based ply whose position the learner is asked about. */
  readonly ply: number;
  readonly prompt: string;
  readonly hint?: string;
  readonly explanation?: string;
  readonly expected: readonly string[];
}

/** A side branch shown from a ply of the mainline (a "variation"). */
export interface LessonVariation {
  readonly id: string;
  readonly title: string;
  /** 0 = the lesson's start position; otherwise the ply the branch leaves from. */
  readonly fromPly: number;
  readonly moves: readonly string[];
  readonly comment?: string;
  /** Optional perspective override, e.g. a White side line in a Black course. */
  readonly side?: CourseColor;
}

/**
 * A published source that backs a claim in an informational lesson. The URL
 * must be http(s); the web app renders it as an external link.
 */
export interface Citation {
  readonly title: string;
  readonly url: string;
  readonly author?: string;
  readonly year?: string;
}

/**
 * A chapter groups lessons under a divider in the table of contents. Its test
 * is an ordered list of quiz ids answered after every lesson in the chapter is
 * complete; finishing the test unlocks the next chapter.
 */
export interface Chapter {
  readonly id: string;
  readonly title: string;
  /** Quiz ids that form the chapter test. */
  readonly testQuizzes: readonly string[];
}

interface LessonBase {
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  /** Chapter id shown as a divider in the table of contents. */
  readonly chapter?: string;
}

/**
 * The line a reading's SAN mentions replay against. Without one a reading
 * follows the course opening from the standard start position; a reading about
 * its own game or line sets this instead.
 */
export interface ReadingAnchor {
  readonly startFen: string;
  readonly moves: readonly string[];
}

/** A lesson practised on the board: prompts sitting on plies of a mainline. */
export interface InteractiveLesson extends LessonBase {
  readonly kind: 'interactive';
  readonly startFen: string;
  /** Mainline SAN moves from `startFen`; coach and learner alternate. */
  readonly moves: readonly string[];
  readonly steps: readonly LessonStep[];
  readonly variations?: readonly LessonVariation[];
  /** Optional perspective override for this lesson; defaults to the course side. */
  readonly side?: CourseColor;
}

/** Reading material about the opening; every claim carries a citation. */
export interface InformationalLesson extends LessonBase {
  readonly kind: 'informational';
  readonly body: string;
  readonly citations: readonly Citation[];
  /** The line its move mentions replay against; the course opening when omitted. */
  readonly anchor?: ReadingAnchor;
}

/**
 * A practice set: the lesson is the quiz questions attached to it (added with
 * `lessonId`), answered one at a time, and completes when every one is right.
 */
export interface PracticeLesson extends LessonBase {
  readonly kind: 'practice';
}

/** Platforms whose player a video lesson can embed. */
export type VideoProvider = 'youtube' | 'twitch' | 'kick';

/**
 * A video or stream watched as a lesson: a YouTube video, a Twitch channel or
 * VOD, or a Kick channel or VOD. `url` is the canonical watch URL; the player
 * is embedded by `src/shared/video.ts`.
 */
export interface VideoLesson extends LessonBase {
  readonly kind: 'video';
  readonly provider: VideoProvider;
  readonly url: string;
  /** Channel or publisher name shown with the platform, e.g. "YouTube · Chess School". */
  readonly channel?: string;
}

export type Lesson = InteractiveLesson | InformationalLesson | PracticeLesson | VideoLesson;

interface QuizBase {
  readonly id: string;
  readonly prompt: string;
  /** Explanation shown after a correct answer. */
  readonly explanation?: string;
  /**
   * Feedback shown after an incorrect answer. Choice options can override it
   * with their own `feedback`.
   */
  readonly wrongFeedback?: string;
  /** Links a quiz item back to the lesson it tests, when applicable. */
  readonly lessonId?: string;
}

/** "Find the move in this position", graded against `accepted` SAN moves. */
export interface MoveQuiz extends QuizBase {
  readonly kind: 'move';
  readonly fen: string;
  readonly accepted: readonly string[];
  /**
   * Feedback for specific wrong moves, keyed by canonical SAN. A learner can try
   * any legal move, so this takes precedence over `wrongFeedback`: the author can
   * explain the move that was actually played instead of guessing one.
   */
  readonly feedbackByMove?: Readonly<Record<string, string>>;
}

export interface ChoiceQuizOption {
  readonly id: string;
  readonly text: string;
  /** Feedback shown when the learner picks this option (usually a wrong one). */
  readonly feedback?: string;
}

/** A multiple-choice question; `answerId` must be one of the option ids. */
export interface ChoiceQuiz extends QuizBase {
  readonly kind: 'choice';
  readonly options: readonly ChoiceQuizOption[];
  readonly answerId: string;
}

export type QuizItem = MoveQuiz | ChoiceQuiz;

export interface Course {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  /** The colour the learner plays. */
  readonly side: CourseColor;
  readonly opening: CourseOpening | null;
  readonly author: CourseAuthor;
  readonly status: CourseStatus;
  /** Ordered chapters: the dividers of the course overview. */
  readonly chapters: readonly Chapter[];
  readonly lessons: readonly Lesson[];
  readonly quizzes: readonly QuizItem[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** What the web app and course MCP tools may read. Never contains the token. */
export type PublicCourse = Course;

/**
 * On-disk form of a course. The author token hash lets the same agent keep
 * editing a course after a restart, exactly like a seat token on a game.
 */
export interface CourseSnapshot {
  readonly version: 1;
  readonly course: Course;
  readonly authorTokenHash: string;
}

export interface QuizAttemptSummary {
  readonly attempts: number;
  readonly correct: number;
}

/**
 * Per-learner progress. `completed` keys are `${lessonId}:${ply}`. The
 * `learnerId` is the signed-in account's id, or the browser's anonymous id
 * while signed out.
 */
export interface ProgressView {
  readonly courseId: string;
  readonly learnerId: string;
  readonly completed: readonly string[];
  /** Ids of informational and video lessons the learner has marked as read/watched. */
  readonly read: readonly string[];
  readonly quiz: Readonly<Record<string, QuizAttemptSummary>>;
  readonly updatedAt: number;
}

/** Public read model; mutation happens on an internal MutableCourseProgress. */
export type CourseProgress = ProgressView;

/** SAN/UCI string, or a from/to object, matching the game API's MoveInput. */
export type CourseMoveInput =
  | string
  | {
      readonly from: string;
      readonly to: string;
      readonly promotion?: 'q' | 'r' | 'b' | 'n';
    };

export interface CreateCourseRequest {
  readonly name: string;
  /**
   * The colour the learner plays. Omitted means the opening's main perspective
   * (or White for a free-form course).
   */
  readonly side?: CourseColor;
  readonly title?: string;
  readonly description?: string;
  /** Selected from the catalog; the server replays it before storing. */
  readonly opening?: CourseOpening | null;
}

export interface CreateCourseResponse {
  readonly course: PublicCourse;
  readonly token: string;
}

export interface CourseListResponse {
  readonly courses: readonly PublicCourse[];
  /**
   * Present when the request carries a learner identity — a signed-in account
   * or a `learnerId` query — with only non-empty progress included.
   */
  readonly progress?: Readonly<Record<string, CourseProgress>>;
}

export interface CourseResponse {
  readonly course: PublicCourse;
}

export interface CourseProgressResponse {
  readonly progress: CourseProgress;
}

export interface StepAttemptRequest {
  /** Browser learner id used while signed out; a signed-in account id wins. */
  readonly learnerId: string;
  /** The step's 1-based ply (the move about to be played). */
  readonly ply: number;
  readonly move: CourseMoveInput;
}

/** Mark an informational lesson as read, which completes it. */
export interface ReadLessonRequest {
  /** Browser learner id used while signed out; a signed-in account id wins. */
  readonly learnerId: string;
}

export interface StepAttemptResult {
  readonly accepted: boolean;
  /** Canonical SAN of the attempt, or null when it could not be parsed. */
  readonly playedSan: string | null;
  readonly expected: readonly string[];
  readonly explanation?: string;
  readonly hint?: string;
  readonly progress: CourseProgress;
}

export interface QuizAnswerRequest {
  /** Browser learner id used while signed out; a signed-in account id wins. */
  readonly learnerId: string;
  /** Option id for choice quizzes; SAN/UCI/from-to for move quizzes. */
  readonly answer: CourseMoveInput;
}

export interface QuizAnswerResult {
  readonly correct: boolean;
  readonly correctAnswer: string;
  /** Explanation for a correct answer. */
  readonly explanation?: string;
  /** Custom feedback for an incorrect answer, when the author provided it. */
  readonly feedback?: string;
  readonly progress: CourseProgress;
}

export interface PublishCourseRequest {
  readonly token: string;
}
