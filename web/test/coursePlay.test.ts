import { describe, expect, it } from 'vitest';

import type { Course, CourseProgress } from '../../src/shared/course';
import { courseOutline } from '../../src/shared/courseAccess';
import { resumeTarget } from '../src/lib/coursePlay';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function course(): Course {
  return {
    id: 'course-1',
    title: 'Ruy Lopez',
    side: 'white',
    opening: null,
    author: { kind: 'llm', name: 'Coach' },
    status: 'ready',
    chapters: [{ id: 'history', title: 'History', testQuizzes: [] }],
    lessons: [
      {
        id: 'origins',
        kind: 'informational',
        title: 'Origins',
        chapter: 'history',
        body: 'Named after a Spanish priest.',
        citations: [{ title: 'Libro', url: 'https://example.com/libro' }]
      },
      {
        id: 'intro',
        kind: 'interactive',
        title: 'Main line',
        chapter: 'history',
        startFen: START,
        moves: ['e4', 'e5'],
        steps: [{ ply: 1, prompt: 'Take the centre.', expected: ['e4'] }]
      }
    ],
    quizzes: [],
    createdAt: 1,
    updatedAt: 1
  };
}

function progress(overrides: Readonly<Partial<CourseProgress>> = {}): CourseProgress {
  return {
    courseId: 'course-1',
    learnerId: 'learner-1',
    completed: [],
    read: [],
    quiz: {},
    updatedAt: 1,
    ...overrides
  };
}

describe('where the course page opens', { tags: ['unit'] }, () => {
  it('opens on the table of contents for a course never started', () => {
    const target = resumeTarget(courseOutline(course(), progress()), null);

    expect(target).toEqual({ lessonId: 'origins', ply: 0, showOverview: true });
  });

  it('resumes the lesson and ply the learner was on', () => {
    const outline = courseOutline(
      course(),
      progress({ read: ['origins'], completed: ['intro:1'] })
    );

    expect(resumeTarget(outline, { lessonId: 'intro', ply: 1 })).toEqual({
      lessonId: 'intro',
      ply: 1,
      showOverview: false
    });
  });

  it('clamps a remembered ply and drops it for a reading', () => {
    const outline = courseOutline(
      course(),
      progress({ read: ['origins'], completed: ['intro:1'] })
    );

    expect(resumeTarget(outline, { lessonId: 'intro', ply: 99 }).ply).toBe(2);
    expect(resumeTarget(outline, { lessonId: 'origins', ply: 2 })).toEqual({
      lessonId: 'origins',
      ply: 0,
      showOverview: false
    });
  });

  it('falls back to the overview when the course has since locked the resumed lesson', () => {
    // Fresh progress: the interactive lesson now waits behind the unread reading.
    const target = resumeTarget(courseOutline(course(), progress()), {
      lessonId: 'intro',
      ply: 1
    });

    expect(target).toEqual({ lessonId: 'origins', ply: 0, showOverview: true });
  });

  it('forgets a resume for a lesson the course no longer has', () => {
    const target = resumeTarget(courseOutline(course(), progress()), {
      lessonId: 'gone',
      ply: 2
    });

    expect(target).toEqual({ lessonId: 'origins', ply: 0, showOverview: false });
  });
});
