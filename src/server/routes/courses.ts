import type { Express } from 'express';

import { evaluateQuiz, evaluateStep } from '../../courses/session.js';
import { UserError } from '../../errors.js';
import type { Course, CourseProgress, ProgressView, QuizItem } from '../../shared/course.js';
import {
  courseOutline,
  findOutlineLesson,
  quizLocked,
  type OutlineLesson
} from '../../shared/courseAccess.js';
import { openingSide } from '../../shared/openings.js';
import { firstNonEmpty } from '../../shared/text.js';
import {
  createCourseSchema,
  lessonReadSchema,
  parseBody,
  publishCourseSchema,
  quizAnswerSchema,
  stepAttemptSchema
} from '../schemas.js';
import { sessionProfile, type CookieRequest } from '../session.js';
import type { ServerContext } from '../types.js';

/**
 * Course progress belongs to the signed-in account; a signed-out browser keeps
 * using the learner id it stores locally. The account id always wins so the same
 * learner picks up their progress after signing in on another browser.
 */
function learnerIdFor(ctx: Readonly<ServerContext>, req: CookieRequest, supplied: string): string {
  return sessionProfile(ctx.profiles, req)?.id ?? supplied;
}

/**
 * The lesson a learner may work on now. Content is gated by the shared
 * `courseOutline`, so a locked lesson is refused here even if the client
 * offers it.
 */
function openLesson(
  course: Readonly<Course>,
  lessonId: string,
  progress: Readonly<CourseProgress>
): OutlineLesson {
  const entry = findOutlineLesson(courseOutline(course, progress), lessonId);
  if (!entry) throw new UserError(`Lesson not found: ${lessonId}.`);
  if (entry.status === 'locked') {
    throw new UserError(
      `Lesson "${entry.lesson.title}" is locked. Complete the material before it first.`
    );
  }
  return entry;
}

/** Refuse a quiz whose lesson, chapter test, or course is not finished yet. */
function assertQuizOpen(
  course: Readonly<Course>,
  quiz: Readonly<QuizItem>,
  progress: Readonly<CourseProgress>
): void {
  const outline = courseOutline(course, progress);
  if (!quizLocked(quiz, progress, outline)) return;

  const chapter = outline.chapters.find((entry) =>
    entry.test.quizzes.some((candidate) => candidate.id === quiz.id)
  );
  if (chapter) {
    throw new UserError(
      `Quiz "${quiz.id}" is locked until chapter "${chapter.title}" is complete.`
    );
  }
  if (quiz.lessonId !== undefined) {
    const lesson = course.lessons.find((candidate) => candidate.id === quiz.lessonId);
    throw new UserError(
      `Quiz "${quiz.id}" unlocks once lesson "${lesson?.title ?? quiz.lessonId}" is finished.`
    );
  }
  throw new UserError(`Quiz "${quiz.id}" unlocks once the course is complete.`);
}

/** Course listing/authoring plus learner progress and play-through grading. */
export function registerCourseRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  const { courses, courseProgress } = ctx;

  app.get('/api/courses', (req, res) => {
    const all = courses.list();
    const supplied = typeof req.query.learnerId === 'string' ? req.query.learnerId : '';
    const learnerId = learnerIdFor(ctx, req, supplied);
    if (!learnerId) {
      res.json({ courses: all });
      return;
    }

    const progress: Record<string, ProgressView> = {};
    for (const course of all) {
      const entry = courseProgress.get(course.id, learnerId);
      if (entry.updatedAt > 0) progress[course.id] = entry;
    }
    res.json({ courses: all, progress });
  });

  app.get('/api/courses/:id', (req, res) => {
    res.json({ course: courses.get(req.params.id) });
  });

  app.post('/api/courses', (req, res) => {
    const body = parseBody(createCourseSchema, req.body);
    const opening = body.opening ?? null;
    const created = courses.create({
      title:
        body.title === undefined
          ? firstNonEmpty('Untitled', opening?.name)
          : firstNonEmpty('Untitled', body.title.trim()),
      side: body.side ?? (opening ? openingSide(opening.name, opening.moves) : 'white'),
      opening,
      authorKind: 'human',
      authorName: body.name,
      ...(body.description ? { description: body.description } : {})
    });
    res.status(201).json(created);
  });

  app.post('/api/courses/:id/publish', (req, res) => {
    const body = parseBody(publishCourseSchema, req.body);
    res.json({ course: courses.publish(req.params.id, body.token) });
  });

  app.delete('/api/courses/:id', (req, res) => {
    courses.delete(req.params.id);
    courseProgress.remove(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/courses/:id/progress', (req, res) => {
    const course = courses.get(req.params.id);
    const supplied = typeof req.query.learnerId === 'string' ? req.query.learnerId : '';
    const learnerId = learnerIdFor(ctx, req, supplied);
    res.json({ progress: courseProgress.get(course.id, learnerId) });
  });

  app.post('/api/courses/:id/lessons/:lessonId/attempt', (req, res) => {
    const body = parseBody(stepAttemptSchema, req.body);
    const course = courses.get(req.params.id);
    const learnerId = learnerIdFor(ctx, req, body.learnerId);
    openLesson(course, req.params.lessonId, courseProgress.get(course.id, learnerId));
    const outcome = evaluateStep(course, req.params.lessonId, body.ply, body.move);
    const progress = outcome.accepted
      ? courseProgress.recordStep(course.id, learnerId, req.params.lessonId, body.ply)
      : courseProgress.get(course.id, learnerId);
    res.json({ ...outcome, progress });
  });

  app.post('/api/courses/:id/lessons/:lessonId/read', (req, res) => {
    const body = parseBody(lessonReadSchema, req.body);
    const course = courses.get(req.params.id);
    const learnerId = learnerIdFor(ctx, req, body.learnerId);
    const entry = openLesson(course, req.params.lessonId, courseProgress.get(course.id, learnerId));
    if (entry.lesson.kind !== 'informational') {
      throw new UserError(
        `Lesson "${entry.lesson.title}" is interactive; complete its steps instead.`
      );
    }
    const progress = courseProgress.recordRead(course.id, learnerId, entry.lesson.id);
    res.json({ progress });
  });

  app.post('/api/courses/:id/quizzes/:quizId/answer', (req, res) => {
    const body = parseBody(quizAnswerSchema, req.body);
    const course = courses.get(req.params.id);
    const quiz = course.quizzes.find((candidate) => candidate.id === req.params.quizId);
    if (!quiz) throw new UserError(`Quiz not found: ${req.params.quizId}.`);
    const learnerId = learnerIdFor(ctx, req, body.learnerId);
    assertQuizOpen(course, quiz, courseProgress.get(course.id, learnerId));
    const outcome = evaluateQuiz(quiz, body.answer);
    const progress = courseProgress.recordQuiz(course.id, learnerId, quiz.id, outcome.correct);
    res.json({ ...outcome, progress });
  });
}
