import { Chess, SQUARES, type Square } from 'chess.js';

import type { CourseMoveInput, CourseProgress } from '../../../src/shared/course';
import { findOutlineLesson, type CourseOutline } from '../../../src/shared/courseAccess';
import { isRecord } from '../../../src/shared/guards';
import type { MoveRecord } from '../../../src/shared/protocol';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const RESUME_PREFIX = 'chess-mcp:course-position:';
const SQUARE_SET = new Set<string>(SQUARES);

function isSquare(value: string): value is Square {
  return SQUARE_SET.has(value);
}

/** Every FEN of a mainline, starting with the position before the first move. */
export function positions(startFen: string, moves: readonly string[]): string[] {
  try {
    const chess = new Chess(startFen);
    const fens = [chess.fen()];
    for (const move of moves) {
      chess.move(move);
      fens.push(chess.fen());
    }
    return fens;
  } catch {
    return [startFen];
  }
}

export function sanArrow(fen: string, san: string): { from: string; to: string } | null {
  try {
    const chess = new Chess(fen);
    const played = chess.move(san.replaceAll('0', 'O'));
    return { from: played.from, to: played.to };
  } catch {
    return null;
  }
}

export function moveRecord(
  startFen: string,
  moves: readonly string[],
  ply: number
): MoveRecord | null {
  if (ply <= 0 || ply > moves.length) return null;
  try {
    const chess = new Chess(startFen);
    for (let index = 0; index < ply - 1; index += 1) {
      const move = moves[index];
      if (!move) return null;
      chess.move(move);
    }
    const san = moves[ply - 1];
    if (!san) return null;
    const played = chess.move(san);
    return {
      san: played.san,
      from: played.from,
      to: played.to,
      color: played.color === 'w' ? 'white' : 'black',
      ...(played.promotion ? { promotion: played.promotion } : {})
    };
  } catch {
    return null;
  }
}

/**
 * Apply one quiz answer to its FEN so the board can show the learner's move
 * instead of snapping straight back to the question position.
 */
export function appliedMove(
  fen: string,
  input: Readonly<CourseMoveInput>
): { fen: string; lastMove: MoveRecord } | null {
  try {
    const chess = new Chess(fen);
    let played;
    if (typeof input === 'string') {
      played = chess.move(input.replaceAll('0', 'O'));
    } else {
      if (!isSquare(input.from) || !isSquare(input.to)) return null;
      played = chess.move({ from: input.from, to: input.to, promotion: input.promotion });
    }
    return {
      fen: chess.fen(),
      lastMove: {
        san: played.san,
        from: played.from,
        to: played.to,
        color: played.color === 'w' ? 'white' : 'black',
        ...(played.promotion ? { promotion: played.promotion } : {})
      }
    };
  } catch {
    return null;
  }
}

export function stepKey(lessonId: string, ply: number): string {
  return `${lessonId}:${ply}`;
}

export function emptyProgress(courseId: string, learnerId: string): CourseProgress {
  return { courseId, learnerId, completed: [], read: [], quiz: {}, updatedAt: 0 };
}

interface ResumePoint {
  lessonId: string;
  ply: number;
}

export interface ResumeTarget {
  readonly lessonId: string;
  readonly ply: number;
  /** Whether the course page opens on the table of contents. */
  readonly showOverview: boolean;
}

/**
 * Where the course page opens. A resumed lesson is kept unless the course has
 * gained prerequisites that now lock it; then the learner lands on the
 * overview, at the first lesson they can actually continue.
 */
export function resumeTarget(
  outline: Readonly<CourseOutline>,
  resume: Readonly<ResumePoint> | null
): ResumeTarget {
  const current = outline.currentLessonId ?? outline.lessons[0]?.lesson.id ?? '';
  if (!resume) {
    return { lessonId: current, ply: 0, showOverview: outline.lessons.length > 0 };
  }
  const entry = findOutlineLesson(outline, resume.lessonId);
  if (!entry) return { lessonId: current, ply: 0, showOverview: false };
  if (entry.status === 'locked') return { lessonId: current, ply: 0, showOverview: true };
  return {
    lessonId: entry.lesson.id,
    ply: entry.lesson.kind === 'interactive' ? Math.min(resume.ply, entry.lesson.moves.length) : 0,
    showOverview: false
  };
}

/** Remember the learner's place so reopening a course resumes the same lesson. */
export function loadResume(courseId: string): ResumePoint | null {
  try {
    const raw = window.localStorage.getItem(`${RESUME_PREFIX}${courseId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const { lessonId, ply } = parsed;
    if (typeof lessonId !== 'string' || lessonId.length === 0) return null;
    if (typeof ply !== 'number' || !Number.isInteger(ply) || ply < 0) return null;
    return { lessonId, ply };
  } catch {
    return null;
  }
}

export function saveResume(courseId: string, lessonId: string, ply: number): void {
  try {
    window.localStorage.setItem(`${RESUME_PREFIX}${courseId}`, JSON.stringify({ lessonId, ply }));
  } catch {
    // Without storage the course still works; it just starts from the top.
  }
}

export function clearResume(courseId: string): void {
  try {
    window.localStorage.removeItem(`${RESUME_PREFIX}${courseId}`);
  } catch {
    // Nothing to clean up when storage is unavailable.
  }
}
