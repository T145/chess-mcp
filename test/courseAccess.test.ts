import { describe, expect, it } from 'vitest';

import type { Course, CourseProgress, QuizItem } from '../src/shared/course.js';
import {
  courseOutline,
  lessonComplete,
  lessonContentComplete,
  quizLocked
} from '../src/shared/courseAccess.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function choiceQuiz(id: string, lessonId?: string): QuizItem {
  return {
    kind: 'choice',
    id,
    prompt: `Question ${id}`,
    options: [
      { id: 'right', text: 'Right' },
      { id: 'wrong', text: 'Wrong' }
    ],
    answerId: 'right',
    explanation: 'Because it is right.',
    ...(lessonId === undefined ? {} : { lessonId })
  };
}

/** Two chapters, an informational opener, a chapter test, and an ungrouped lesson. */
function course(): Course {
  return {
    id: 'course-1',
    title: 'Ruy Lopez',
    side: 'white',
    opening: null,
    author: { kind: 'llm', name: 'Coach' },
    status: 'ready',
    chapters: [
      { id: 'history', title: 'History', testQuizzes: ['history-test'] },
      { id: 'theory', title: 'Theory', testQuizzes: [] }
    ],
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
      },
      {
        id: 'next',
        kind: 'interactive',
        title: 'Second chapter lesson',
        chapter: 'theory',
        startFen: START,
        moves: ['d4'],
        steps: [{ ply: 1, prompt: 'Play d4.', expected: ['d4'] }]
      },
      {
        id: 'loose',
        kind: 'interactive',
        title: 'Ungrouped',
        startFen: START,
        moves: ['c4'],
        steps: [{ ply: 1, prompt: 'Play c4.', expected: ['c4'] }]
      }
    ],
    quizzes: [choiceQuiz('intro-quiz', 'intro'), choiceQuiz('history-test'), choiceQuiz('review')],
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

const PASSED = { attempts: 1, correct: 1 };

describe('course access', { tags: ['unit'] }, () => {
  it('opens only the first lesson and locks everything after it', () => {
    const model = course();
    const outline = courseOutline(model, progress());

    expect(outline.chapters.map((chapter) => chapter.title)).toEqual([
      'History',
      'Theory',
      'Lessons'
    ]);
    expect(outline.chapters[0]?.lessons.map((entry) => entry.status)).toEqual(['open', 'locked']);
    expect(outline.chapters[0]?.test.locked).toBe(true);
    expect(outline.chapters[1]?.lessons.map((entry) => entry.status)).toEqual(['locked']);
    expect(outline.chapters[2]?.lessons.map((entry) => entry.status)).toEqual(['locked']);
    expect(outline.reviewLocked).toBe(true);
    expect(outline.currentLessonId).toBe('origins');
    // Lessons plus the chapter test count toward the divider's tally.
    expect(outline.chapters[0]?.done).toBe(0);
    expect(outline.chapters[0]?.total).toBe(3);

    // Quizzes wait: the lesson's quiz for its steps, the test for the chapter.
    expect(quizLocked(choiceQuiz('intro-quiz', 'intro'), progress(), outline)).toBe(true);
    expect(quizLocked(choiceQuiz('history-test'), progress(), outline)).toBe(true);
    expect(quizLocked(choiceQuiz('review'), progress(), outline)).toBe(true);
  });

  it('completes an informational lesson on read, and a lesson only with its quiz', () => {
    const model = course();
    const origins = model.lessons[0];
    const intro = model.lessons[1];
    if (!origins || !intro) throw new Error('missing fixtures');

    expect(lessonComplete(model, origins, progress())).toBe(false);
    expect(lessonComplete(model, origins, progress({ read: ['origins'] }))).toBe(true);

    // Steps alone do not finish a lesson that ends with a quiz.
    const stepsOnly = progress({ read: ['origins'], completed: ['intro:1'] });
    expect(lessonComplete(model, intro, stepsOnly)).toBe(false);
    const finished = progress({
      read: ['origins'],
      completed: ['intro:1'],
      quiz: { 'intro-quiz': PASSED }
    });
    expect(lessonComplete(model, intro, finished)).toBe(true);

    // The quiz unlocks once the steps are done, before it is answered.
    const outline = courseOutline(model, stepsOnly);
    expect(quizLocked(choiceQuiz('intro-quiz', 'intro'), stepsOnly, outline)).toBe(false);
    expect(outline.lessons.map((entry) => entry.status)).toEqual([
      'complete',
      'open',
      'locked',
      'locked'
    ]);
  });

  it('unlocks the chapter test after its lessons and the next chapter after the test', () => {
    const model = course();
    const historyDone = progress({
      read: ['origins'],
      completed: ['intro:1'],
      quiz: { 'intro-quiz': PASSED }
    });
    const beforeTest = courseOutline(model, historyDone);
    expect(beforeTest.chapters[0]?.complete).toBe(false);
    expect(beforeTest.chapters[0]?.test.locked).toBe(false);
    expect(beforeTest.chapters[0]?.test.passed).toBe(0);
    expect(beforeTest.chapters[0]?.done).toBe(2);
    expect(beforeTest.chapters[1]?.lessons[0]?.status).toBe('locked');
    expect(beforeTest.currentLessonId).toBeNull();
    expect(beforeTest.reviewLocked).toBe(true);

    const testPassed = progress({
      read: ['origins'],
      completed: ['intro:1'],
      quiz: { 'intro-quiz': PASSED, 'history-test': PASSED }
    });
    const afterTest = courseOutline(model, testPassed);
    expect(afterTest.chapters[0]?.complete).toBe(true);
    expect(afterTest.chapters[0]?.test.complete).toBe(true);
    expect(afterTest.chapters[0]?.done).toBe(3);
    expect(afterTest.chapters[1]?.lessons[0]?.status).toBe('open');
    expect(afterTest.currentLessonId).toBe('next');
    // The ungrouped lesson and the review still wait for the second chapter.
    expect(afterTest.chapters[2]?.lessons[0]?.status).toBe('locked');
    expect(afterTest.reviewLocked).toBe(true);
  });

  it('opens the ungrouped group and the review once every chapter is done', () => {
    const model = course();
    const theoryDone = progress({
      read: ['origins'],
      completed: ['intro:1', 'next:1'],
      quiz: { 'intro-quiz': PASSED, 'history-test': PASSED }
    });
    const outline = courseOutline(model, theoryDone);
    expect(outline.chapters[1]?.complete).toBe(true);
    expect(outline.chapters[2]?.lessons[0]?.status).toBe('open');
    expect(outline.currentLessonId).toBe('loose');
    // The trailing group counts as a chapter, so the review waits for it too.
    expect(outline.reviewLocked).toBe(true);
    expect(quizLocked(choiceQuiz('review'), theoryDone, outline)).toBe(true);

    const lessonsDone = progress({
      read: ['origins'],
      completed: ['intro:1', 'next:1', 'loose:1'],
      quiz: { 'intro-quiz': PASSED, 'history-test': PASSED }
    });
    const beforeReview = courseOutline(model, lessonsDone);
    expect(beforeReview.reviewLocked).toBe(false);
    expect(beforeReview.reviewComplete).toBe(false);
    expect(beforeReview.currentLessonId).toBeNull();
    expect(beforeReview.chapters[2]?.lessons[0]?.status).toBe('complete');
    expect(quizLocked(choiceQuiz('review'), lessonsDone, beforeReview)).toBe(false);

    const allDone = progress({
      read: ['origins'],
      completed: ['intro:1', 'next:1', 'loose:1'],
      quiz: { 'intro-quiz': PASSED, 'history-test': PASSED, review: PASSED }
    });
    expect(courseOutline(model, allDone).reviewComplete).toBe(true);
  });

  it('completes a video when watched and a practice set when its questions are right', () => {
    const model: Course = {
      ...course(),
      chapters: [{ id: 'history', title: 'History', testQuizzes: [] }],
      lessons: [
        {
          id: 'film',
          kind: 'video',
          title: 'Documentary',
          chapter: 'history',
          provider: 'youtube',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
        },
        { id: 'drill', kind: 'practice', title: 'Tactics drill', chapter: 'history' },
        {
          id: 'next',
          kind: 'interactive',
          title: 'Next lesson',
          chapter: 'history',
          startFen: START,
          moves: ['d4'],
          steps: [{ ply: 1, prompt: 'Play d4.', expected: ['d4'] }]
        }
      ],
      quizzes: [
        choiceQuiz('film-q', 'film'),
        choiceQuiz('drill-q1', 'drill'),
        choiceQuiz('drill-q2', 'drill')
      ]
    };
    const film = model.lessons[0];
    const drill = model.lessons[1];
    if (!film || !drill) throw new Error('missing fixtures');
    expect(lessonContentComplete(film, progress())).toBe(false);
    expect(lessonContentComplete(drill, progress())).toBe(true);

    // A video is watched when read; its question unlocks with it, not before.
    const watched = progress({ read: ['film'] });
    const afterRead = courseOutline(model, watched);
    expect(afterRead.lessons.map((entry) => entry.status)).toEqual(['open', 'locked', 'locked']);
    expect(quizLocked(choiceQuiz('film-q', 'film'), progress(), afterRead)).toBe(true);
    expect(quizLocked(choiceQuiz('film-q', 'film'), watched, afterRead)).toBe(false);

    // Passing its question completes the video, which opens the practice set;
    // the practice set's questions are open at once.
    const filmDone = progress({ read: ['film'], quiz: { 'film-q': PASSED } });
    const drillOpen = courseOutline(model, filmDone);
    expect(drillOpen.lessons.map((entry) => entry.status)).toEqual(['complete', 'open', 'locked']);
    expect(quizLocked(choiceQuiz('drill-q1', 'drill'), filmDone, drillOpen)).toBe(false);

    // The practice set completes only when every question is right.
    const partial = progress({
      read: ['film'],
      quiz: { 'film-q': PASSED, 'drill-q1': PASSED }
    });
    expect(courseOutline(model, partial).lessons[1]?.status).toBe('open');

    const drillDone = progress({
      read: ['film'],
      quiz: { 'film-q': PASSED, 'drill-q1': PASSED, 'drill-q2': PASSED }
    });
    const nextOpen = courseOutline(model, drillDone);
    expect(nextOpen.lessons[1]?.status).toBe('complete');
    expect(nextOpen.lessons[2]?.status).toBe('open');
  });
});
