import type { Course, Lesson } from '../../../../src/shared/course';
import { HistoryIcon } from '../Icons';

/** Per-lesson and course-level historical context for the course page. */
export function HistoryTab({
  lesson,
  course
}: Readonly<{ lesson: Lesson | null; course: Course }>) {
  return (
    <div className="space-y-4">
      <section>
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
          <HistoryIcon className="h-3.5 w-3.5" />
          Lesson history
        </p>
        {lesson?.history ? (
          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink">
            {lesson.history}
          </p>
        ) : (
          <p className="mt-2 text-sm">
            No lesson history yet. The author can add it when writing the lesson.
          </p>
        )}
      </section>

      <section>
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
          <HistoryIcon className="h-3.5 w-3.5" />
          Course history
        </p>
        {course.history ? (
          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink">
            {course.history}
          </p>
        ) : (
          <p className="mt-2 text-sm">
            No course history yet. The author can set it with set_course_history on the course
            MCP endpoint.
          </p>
        )}
      </section>
    </div>
  );
}
