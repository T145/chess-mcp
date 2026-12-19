import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { Course, CourseProgress } from '../../src/shared/course';
import { courseOutline } from '../../src/shared/courseAccess';
import { CourseOverview } from '../src/components/course/CourseOverview';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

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
        moves: ['e4', 'e5', 'Nf3'],
        steps: [{ ply: 1, prompt: 'Take the centre.', expected: ['e4'] }]
      }
    ],
    quizzes: [
      {
        kind: 'choice',
        id: 'history-test',
        prompt: 'Who analysed the opening in 1561?',
        options: [
          { id: 'lopez', text: 'Ruy Lopez de Segura' },
          { id: 'morphy', text: 'Paul Morphy' }
        ],
        answerId: 'lopez',
        explanation: 'Ruy Lopez analysed it in his 1561 book.'
      }
    ],
    createdAt: 1,
    updatedAt: 1
  };
}

const EMPTY: CourseProgress = {
  courseId: 'course-1',
  learnerId: 'learner-1',
  completed: [],
  read: [],
  quiz: {},
  updatedAt: 0
};

describe('the course overview', { tags: ['component'] }, () => {
  it('groups lessons under chapter dividers and disables locked rows', () => {
    const model = course();
    const onSelectLesson = vi.fn<(lessonId: string) => void>();
    const onSelectTest = vi.fn<(chapterId: string) => void>();
    render(
      <CourseOverview
        outline={courseOutline(model, EMPTY)}
        selectedLessonId={null}
        selectedChapterId={null}
        onSelectLesson={onSelectLesson}
        onSelectTest={onSelectTest}
        onClose={() => {}}
      />
    );

    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Theory' })).toBeTruthy();
    // Two lessons plus the chapter test, none done yet.
    expect(screen.getByText('0/3')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Origins/u }));
    expect(onSelectLesson).toHaveBeenCalledWith('origins');

    // The second lesson and the chapter test are locked behind the reading.
    const lockedLesson = screen.getByRole('button', { name: /Main line/u });
    expect((lockedLesson as HTMLButtonElement).disabled).toBe(true);
    const lockedTest = screen.getByRole('button', { name: /Chapter test/u });
    expect((lockedTest as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(lockedTest);
    expect(onSelectTest).not.toHaveBeenCalled();

    expect(screen.getByRole('link', { name: /Back to Your Courses/u }).getAttribute('href')).toBe(
      '/classroom'
    );
  });

  it('opens the chapter test once the chapter lessons are complete', () => {
    const model = course();
    const progress: CourseProgress = {
      ...EMPTY,
      read: ['origins'],
      completed: ['intro:1']
    };
    const onSelectTest = vi.fn<(chapterId: string) => void>();
    render(
      <CourseOverview
        outline={courseOutline(model, progress)}
        selectedLessonId={null}
        selectedChapterId={null}
        onSelectLesson={() => {}}
        onSelectTest={onSelectTest}
        onClose={() => {}}
      />
    );

    expect(screen.getByText('2/3')).toBeTruthy();
    const test = screen.getByRole('button', { name: /Chapter test/u });
    expect((test as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(test);
    expect(onSelectTest).toHaveBeenCalledWith('history');
  });

  it('labels practice and video lessons with their own icons', () => {
    const model: Course = {
      ...course(),
      chapters: [{ id: 'history', title: 'History', testQuizzes: [] }],
      lessons: [
        { id: 'drill', kind: 'practice', title: 'Tactics drill', chapter: 'history' },
        {
          id: 'film',
          kind: 'video',
          title: 'Documentary',
          chapter: 'history',
          provider: 'youtube',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          channel: 'Chess School'
        }
      ],
      quizzes: []
    };
    render(
      <CourseOverview
        outline={courseOutline(model, EMPTY)}
        selectedLessonId={null}
        selectedChapterId={null}
        onSelectLesson={() => {}}
        onSelectTest={() => {}}
        onClose={() => {}}
      />
    );

    const practice = screen.getByRole('button', { name: /Tactics drill/u });
    expect(practice.textContent).toContain('Practice');
    // The trainable glyph is filled like Chess.com's icon font; the outline
    // icons leave the svg fill at none.
    expect(practice.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');

    const film = screen.getByRole('button', { name: /Documentary/u });
    expect(film.textContent).toContain('YouTube · Chess School');
  });
});
