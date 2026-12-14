import type { Express } from 'express';

import { evaluateQuiz, evaluateStep } from '../../courses/session.js';
import { UserError } from '../../errors.js';
import type { ProgressView } from '../../shared/course.js';
import { openingSide } from '../../shared/openings.js';
import { firstNonEmpty } from '../../shared/text.js';
import {
  createCourseSchema,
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
function learnerIdFor(
  ctx: Readonly<ServerContext>,
  req: CookieRequest,
  supplied: string
): string {
  return sessionProfile(ctx.profiles, req)?.id ?? supplied;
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
      if (entry.updatedAt > 0 || entry.completed.length > 0 || Object.keys(entry.quiz).length > 0) {
        progress[course.id] = entry;
      }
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
      ...(body.description ? { description: body.description } : {}),
      ...(body.history ? { history: body.history } : {})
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
    const outcome = evaluateStep(course, req.params.lessonId, body.ply, body.move);
    const progress = outcome.accepted
      ? courseProgress.recordStep(course.id, learnerId, req.params.lessonId, body.ply)
      : courseProgress.get(course.id, learnerId);
    res.json({ ...outcome, progress });
  });

  app.post('/api/courses/:id/quizzes/:quizId/answer', (req, res) => {
    const body = parseBody(quizAnswerSchema, req.body);
    const course = courses.get(req.params.id);
    const quiz = course.quizzes.find((candidate) => candidate.id === req.params.quizId);
    if (!quiz) throw new UserError(`Quiz not found: ${req.params.quizId}.`);
    const learnerId = learnerIdFor(ctx, req, body.learnerId);
    const outcome = evaluateQuiz(quiz, body.answer);
    const progress = courseProgress.recordQuiz(course.id, learnerId, quiz.id, outcome.correct);
    res.json({ ...outcome, progress });
  });
}
