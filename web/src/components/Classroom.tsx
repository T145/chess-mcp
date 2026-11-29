import type { PublicCourse } from '../../../src/shared/course';
import { displayCourseTitle } from '../lib/courseDisplay';
import { useLive, type LiveState } from '../lib/live';
import { Link } from '../lib/router';
import { ChevronRightIcon, PlusIcon } from './Icons';

function CourseCard({
  course,
  progress
}: Readonly<{
  course: PublicCourse;
  progress: LiveState['progress'];
}>) {
  const ready = course.status === 'ready';
  const entry = progress[course.id];
  const totalSteps = course.lessons.reduce((sum, lesson) => sum + lesson.steps.length, 0);
  const doneSteps = entry
    ? course.lessons.reduce(
        (sum, lesson) =>
          sum +
          lesson.steps.filter((step) => entry.completed.includes(`${lesson.id}:${step.ply}`)).length,
        0
      )
    : 0;
  const started = Boolean(
    entry && (entry.completed.length > 0 || Object.keys(entry.quiz).length > 0)
  );
  const doneQuestions = entry
    ? course.quizzes.filter((quiz) => (entry.quiz[quiz.id]?.correct ?? 0) > 0).length
    : 0;
  const totalItems = totalSteps + course.quizzes.length;
  const doneItems = doneSteps + doneQuestions;
  const percent = totalItems === 0 ? 0 : Math.min(100, Math.round((doneItems / totalItems) * 100));
  const label = ready ? (started ? 'Continue' : 'Start course') : 'Open draft';
  return (
    <article className="panel fade-up flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] tracking-wide text-muted">{course.id}</span>
        <span className={`chip ${ready ? 'chip-llm' : 'chip-open'}`}>
          {ready ? 'Ready' : 'Draft'}
        </span>
      </div>

      <div className="min-w-0">
        <h3 className="truncate text-sm font-semibold">{displayCourseTitle(course)}</h3>
        <p className="mt-0.5 truncate text-[11px] text-muted">
          {course.opening
            ? `${course.opening.name} (${course.opening.eco})`
            : 'Free-form course'}
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <span className="chip">Learns {course.side}</span>
      </div>

      <div className="relative">
        <progress
          className="sr-only"
          value={percent}
          max={100}
          aria-label={`Course progress: ${percent}%`}
        />
        <div
          aria-hidden="true"
          className="h-5 overflow-hidden rounded-full border border-line bg-panel-2"
        >
          <div
            className="h-full rounded-full bg-accent/60 transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-ink"
        >
          {percent}%
        </span>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-line pt-2 text-[11px] text-muted">
        <span className="min-w-0 truncate">{course.author.name}</span>
        <span className="shrink-0 text-right">
          {new Date(course.updatedAt).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit'
          })}
        </span>
      </div>

      <Link to={`/course/${course.id}`} className="btn btn-primary py-1.5 text-xs">
        {label}
        <ChevronRightIcon className="h-3.5 w-3.5" />
      </Link>
    </article>
  );
}

export function Classroom({ onNewCourse }: Readonly<{ onNewCourse: () => void }>) {
  const { courses, progress } = useLive();
  const sorted = Object.values(courses).toSorted((a, b) => b.updatedAt - a.updatedAt);
  const ready = sorted.filter((course) => course.status === 'ready').length;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-14 sm:px-6">
      <section className="flex flex-col gap-6 py-10 sm:py-14 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Learn openings with an <span className="text-accent-strong">AI coach</span>.
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-muted sm:text-base">
            Pick an opening, give the authoring prompt to an agent, and practise the mainline,
            side lines, and quizzes on a real board. Progress is saved per browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 items-center rounded-xl border border-line bg-panel px-4 text-sm">
            <span className="font-semibold text-ink">{ready}</span>{' '}
            <span className="text-muted">ready {ready === 1 ? 'course' : 'courses'}</span>
          </div>
          <button type="button" className="btn btn-primary h-10 px-4" onClick={onNewCourse}>
            <PlusIcon className="h-4 w-4" />
            New course
          </button>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Courses</h2>
          <span className="text-xs text-muted">{sorted.length} total</span>
        </div>

        {sorted.length === 0 ? (
          <div className="panel flex flex-col items-center px-6 py-16 text-center">
            <h3 className="text-lg font-semibold">No courses yet</h3>
            <p className="mt-1 max-w-md text-sm text-muted">
              Create a course, choose an opening, and give the authoring prompt to an MCP agent.
              Lessons appear here as the agent writes them.
            </p>
            <button type="button" className="btn btn-primary mt-5" onClick={onNewCourse}>
              <PlusIcon className="h-4 w-4" />
              Create the first course
            </button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {sorted.map((course) => (
              <CourseCard key={course.id} course={course} progress={progress} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
