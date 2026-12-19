import { Chess } from 'chess.js';

import { UserError } from '../errors.js';
import type {
  Course,
  CourseMoveInput,
  InteractiveLesson,
  Lesson,
  LessonStep,
  QuizItem
} from '../shared/course.js';
import { assertNever } from '../shared/guards.js';
import { parseMoveInput } from '../shared/moves.js';

/** Normalize any accepted move input to canonical SAN, or throw a UserError. */
function parseCourseMove(fen: string, input: Readonly<CourseMoveInput>): string {
  return parseMoveInput(fen, input).san;
}

/** Replay the lesson mainline; fens[i] is the position after i moves. */
function lessonPositions(lesson: Readonly<InteractiveLesson>): string[] {
  const chess = new Chess(lesson.startFen);
  const fens = [chess.fen()];
  for (const move of lesson.moves) {
    chess.move(move);
    fens.push(chess.fen());
  }
  return fens;
}

function findLesson(course: Readonly<Course>, lessonId: string): Lesson {
  const lesson = course.lessons.find((candidate) => candidate.id === lessonId);
  if (!lesson) throw new UserError(`Lesson not found: ${lessonId}.`);
  return lesson;
}

function findStep(lesson: Readonly<InteractiveLesson>, ply: number): LessonStep {
  const step = lesson.steps.find((candidate) => candidate.ply === ply);
  if (!step) throw new UserError(`Lesson "${lesson.title}" has no prompt at ply ${ply}.`);
  return step;
}

/** Why a lesson cannot take a board move, for the kinds that have no steps. */
function stepRefusal(lesson: Exclude<Lesson, InteractiveLesson>): string {
  switch (lesson.kind) {
    case 'informational':
      return `Lesson "${lesson.title}" is informational; mark it as read instead.`;
    case 'video':
      return `Lesson "${lesson.title}" is a video; mark it as watched instead.`;
    case 'practice':
      return `Lesson "${lesson.title}" is a practice set; answer its questions instead.`;
    default:
      return assertNever(lesson);
  }
}

/** Why a lesson cannot be marked read, or null when it can (a reading or video). */
export function readRefusal(lesson: Readonly<Lesson>): string | null {
  switch (lesson.kind) {
    case 'informational':
    case 'video':
      return null;
    case 'interactive':
      return `Lesson "${lesson.title}" is interactive; complete its steps instead.`;
    case 'practice':
      return `Lesson "${lesson.title}" is a practice set; answer its questions instead.`;
    default:
      return assertNever(lesson);
  }
}

interface StepOutcome {
  accepted: boolean;
  playedSan: string;
  expected: string[];
  explanation?: string;
  hint?: string;
}

/**
 * Grade a learner's move at one lesson step. The move is never committed to the
 * course; the caller decides whether to advance the view.
 */
export function evaluateStep(
  course: Readonly<Course>,
  lessonId: string,
  ply: number,
  move: Readonly<CourseMoveInput>
): StepOutcome {
  const lesson = findLesson(course, lessonId);
  if (lesson.kind !== 'interactive') throw new UserError(stepRefusal(lesson));
  const step = findStep(lesson, ply);
  const fens = lessonPositions(lesson);
  const fenBefore = fens[ply - 1];
  if (!fenBefore) throw new UserError(`Ply ${ply} is outside lesson "${lesson.title}".`);

  const playedSan = parseCourseMove(fenBefore, move);
  const accepted = step.expected.includes(playedSan);

  return {
    accepted,
    playedSan,
    expected: [...step.expected],
    ...(step.explanation === undefined ? {} : { explanation: step.explanation }),
    ...(step.hint === undefined ? {} : { hint: step.hint })
  };
}

interface QuizOutcome {
  correct: boolean;
  correctAnswer: string;
  /** Explanation for a correct answer. */
  explanation?: string;
  /** Custom feedback for an incorrect answer. */
  feedback?: string;
}

/** Grade a quiz answer. Choice answers are option ids; move answers are SAN/UCI. */
export function evaluateQuiz(
  quiz: Readonly<QuizItem>,
  answer: Readonly<CourseMoveInput>
): QuizOutcome {
  if (quiz.kind === 'move') {
    const playedSan = parseCourseMove(quiz.fen, answer);
    const correct = quiz.accepted.includes(playedSan);
    // The learner can try any legal move, so prefer the feedback written for the
    // move actually played over the quiz-level fallback.
    const feedback = correct ? undefined : (quiz.feedbackByMove?.[playedSan] ?? quiz.wrongFeedback);
    return {
      correct,
      correctAnswer: quiz.accepted[0] ?? '',
      ...(correct
        ? quiz.explanation === undefined
          ? {}
          : { explanation: quiz.explanation }
        : feedback === undefined
          ? {}
          : { feedback })
    };
  }

  if (typeof answer !== 'string') {
    throw new UserError('A multiple-choice answer must be an option id.');
  }
  const chosen = quiz.options.find((option) => option.id === answer);
  if (!chosen) {
    throw new UserError(`"${answer}" is not an option for quiz "${quiz.id}".`);
  }
  const correct = answer === quiz.answerId;
  const wrongFeedback = chosen.feedback ?? quiz.wrongFeedback;
  return {
    correct,
    correctAnswer: quiz.answerId,
    ...(correct
      ? quiz.explanation === undefined
        ? {}
        : { explanation: quiz.explanation }
      : wrongFeedback === undefined
        ? {}
        : { feedback: wrongFeedback })
  };
}
