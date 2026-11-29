import { Chess, SQUARES, type PieceSymbol, type Square } from 'chess.js';

import { UserError } from '../errors.js';
import type {
  Course,
  CourseMoveInput,
  Lesson,
  LessonStep,
  QuizItem
} from '../shared/course.js';

const SQUARE_SET = new Set<string>(SQUARES);

function isSquare(value: string): value is Square {
  return SQUARE_SET.has(value);
}

function promotionSymbol(value: string | undefined): PieceSymbol | undefined {
  if (!value) return undefined;
  const piece = value.toLowerCase();
  if (piece === 'q' || piece === 'r' || piece === 'b' || piece === 'n') return piece;
  throw new UserError(`Invalid promotion piece "${value}". Use q, r, b, or n.`);
}

/** Normalize any accepted move input to canonical SAN, or throw a UserError. */
export function parseCourseMove(chess: Readonly<Chess>, input: Readonly<CourseMoveInput>): string {
  try {
    if (typeof input === 'object') {
      const { from, to } = input;
      if (!isSquare(from) || !isSquare(to)) {
        throw new UserError('A move object needs valid "from" and "to" squares.');
      }
      return chess.move({ from, to, promotion: promotionSymbol(input.promotion) }).san;
    }

    const text = input.trim();
    if (!text) throw new UserError('Move is empty.');

    const uci = /^([a-h][1-8])[\s-]?([a-h][1-8])([qrbnQRBN])?$/u.exec(text);
    if (uci) {
      const from = uci[1];
      const to = uci[2];
      if (!from || !to || !isSquare(from) || !isSquare(to)) {
        throw new UserError('UCI move needs valid "from" and "to" squares.');
      }
      return chess.move({ from, to, promotion: promotionSymbol(uci[3]) }).san;
    }

    return chess.move(text.replaceAll('0', 'O')).san;
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(
      `Illegal move "${typeof input === 'string' ? input : JSON.stringify(input)}".`
    );
  }
}

/** Replay the lesson mainline; fens[i] is the position after i moves. */
export function lessonPositions(lesson: Readonly<Lesson>): string[] {
  const chess = new Chess(lesson.startFen);
  const fens = [chess.fen()];
  for (const move of lesson.moves) {
    chess.move(move);
    fens.push(chess.fen());
  }
  return fens;
}

export function findLesson(course: Readonly<Course>, lessonId: string): Lesson {
  const lesson = course.lessons.find((candidate) => candidate.id === lessonId);
  if (!lesson) throw new UserError(`Lesson not found: ${lessonId}.`);
  return lesson;
}

export function findStep(lesson: Readonly<Lesson>, ply: number): LessonStep {
  const step = lesson.steps.find((candidate) => candidate.ply === ply);
  if (!step) throw new UserError(`Lesson "${lesson.title}" has no prompt at ply ${ply}.`);
  return step;
}

export interface StepOutcome {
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
export function evaluateStep(course: Readonly<Course>, lessonId: string, ply: number, move: Readonly<CourseMoveInput>): StepOutcome {
  const lesson = findLesson(course, lessonId);
  const step = findStep(lesson, ply);
  const fens = lessonPositions(lesson);
  const fenBefore = fens[ply - 1];
  if (!fenBefore) throw new UserError(`Ply ${ply} is outside lesson "${lesson.title}".`);

  const playedSan = parseCourseMove(new Chess(fenBefore), move);
  const accepted = step.expected.includes(playedSan);

  return {
    accepted,
    playedSan,
    expected: [...step.expected],
    ...(step.explanation === undefined ? {} : { explanation: step.explanation }),
    ...(step.hint === undefined ? {} : { hint: step.hint })
  };
}

export interface QuizOutcome {
  correct: boolean;
  correctAnswer: string;
  /** Explanation for a correct answer. */
  explanation?: string;
  /** Custom feedback for an incorrect answer. */
  feedback?: string;
}

/** Grade a quiz answer. Choice answers are option ids; move answers are SAN/UCI. */
export function evaluateQuiz(quiz: Readonly<QuizItem>, answer: Readonly<CourseMoveInput>): QuizOutcome {
  if (quiz.kind === 'move') {
    const playedSan = parseCourseMove(new Chess(quiz.fen), answer);
    const correct = quiz.accepted.includes(playedSan);
    return {
      correct,
      correctAnswer: quiz.accepted[0] ?? '',
      ...(correct
        ? quiz.explanation === undefined
          ? {}
          : { explanation: quiz.explanation }
        : quiz.wrongFeedback === undefined
          ? {}
          : { feedback: quiz.wrongFeedback })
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
