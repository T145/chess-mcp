import type { ReactNode } from 'react';

import type { Lesson } from '../../../../src/shared/course';
import type {
  CourseOutline,
  LessonStatus,
  OutlineChapter
} from '../../../../src/shared/courseAccess';
import { videoProviderLabel } from '../../../../src/shared/video';
import { assertNever } from '../../../../src/shared/guards';
import { Link } from '../../lib/router';
import {
  BoardIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  InfoIcon,
  LockIcon,
  PracticeIcon,
  VideoIcon
} from '../Icons';

interface CourseOverviewProps {
  readonly outline: CourseOutline;
  readonly selectedLessonId: string | null;
  readonly selectedChapterId: string | null;
  readonly onSelectLesson: (lessonId: string) => void;
  readonly onSelectTest: (chapterId: string) => void;
  readonly onClose: () => void;
}

function lessonSubtitle(lesson: Readonly<Lesson>): string {
  switch (lesson.kind) {
    case 'informational':
      return 'Reading';
    case 'practice':
      return 'Practice';
    case 'video':
      return `Video · ${videoProviderLabel(lesson.provider)}`;
    case 'interactive':
      return `${lesson.moves.length} ${lesson.moves.length === 1 ? 'move' : 'moves'}`;
    default:
      return assertNever(lesson);
  }
}

/** The row icon that names each kind of lesson. */
function LessonIcon({ lesson }: Readonly<{ lesson: Readonly<Lesson> }>) {
  switch (lesson.kind) {
    case 'informational':
      return <InfoIcon className="h-4 w-4" />;
    case 'practice':
      return <PracticeIcon className="h-4 w-4" />;
    case 'video':
      return <VideoIcon className="h-4 w-4" />;
    case 'interactive':
      return <BoardIcon className="h-4 w-4" />;
    default:
      return assertNever(lesson);
  }
}

function statusLabel(status: LessonStatus, selected: boolean): string {
  if (status === 'complete') return 'Complete';
  if (status === 'open') return selected ? 'Current' : 'Not started';
  return 'Locked';
}

/** The right-hand state glyph: check for done, ring for open, dot for locked. */
function StatusGlyph({ status, selected }: Readonly<{ status: LessonStatus; selected: boolean }>) {
  const ring =
    status === 'open' ? (selected ? 'border-accent-strong' : 'border-muted') : 'border-line';
  return (
    <span className="flex shrink-0 items-center">
      <span className="sr-only">{statusLabel(status, selected)}</span>
      {status === 'complete' ? (
        <CheckIcon className="h-4 w-4 text-emerald-300" />
      ) : (
        <span aria-hidden="true" className={`h-3.5 w-3.5 rounded-full border-2 ${ring}`} />
      )}
    </span>
  );
}

interface TocRowProps {
  readonly icon: ReactNode;
  readonly title: string;
  readonly subtitle: string;
  readonly status: LessonStatus;
  readonly selected: boolean;
  readonly onSelect: () => void;
}

/** One table-of-contents entry: icon, title, subtitle, lock, and status glyph. */
function TocRow({ icon, title, subtitle, status, selected, onSelect }: Readonly<TocRowProps>) {
  const locked = status === 'locked';
  return (
    <button
      type="button"
      disabled={locked}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors ${
        selected ? 'bg-white/10' : locked ? 'opacity-60' : 'hover:bg-white/5'
      }`}
      onClick={onSelect}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-panel-2 text-muted">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{title}</span>
        <span className="block truncate text-xs text-muted">{subtitle}</span>
      </span>
      {locked && <LockIcon className="h-4 w-4 shrink-0 text-muted" />}
      <StatusGlyph status={status} selected={selected} />
    </button>
  );
}

/**
 * The course overview: chapters as dividers, lessons and chapter tests under
 * them, each showing whether it is complete, open, or still locked.
 */
export function CourseOverview({
  outline,
  selectedLessonId,
  selectedChapterId,
  onSelectLesson,
  onSelectTest,
  onClose
}: Readonly<CourseOverviewProps>) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-line px-3.5 py-2">
        <p className="text-xs font-bold uppercase tracking-wider">Table of contents</p>
        <button
          type="button"
          className="btn btn-ghost px-2 py-1 text-muted"
          onClick={onClose}
          aria-label="Close table of contents"
          title="Close table of contents"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {outline.chapters.map((chapter) => (
          <section key={chapter.id || 'lessons'}>
            <div className="flex items-center justify-between gap-2 border-b border-line bg-panel-2 px-3.5 py-2">
              <h2 className="truncate text-sm font-semibold">{chapter.title}</h2>
              <span className="shrink-0 text-xs text-muted">
                {chapter.done}/{chapter.total}
              </span>
            </div>

            <ul className="divide-y divide-line/60">
              {chapter.lessons.map(({ lesson, status }) => (
                <li key={lesson.id}>
                  <TocRow
                    icon={<LessonIcon lesson={lesson} />}
                    title={lesson.title}
                    subtitle={lessonSubtitle(lesson)}
                    status={status}
                    selected={lesson.id === selectedLessonId}
                    onSelect={() => {
                      onSelectLesson(lesson.id);
                    }}
                  />
                </li>
              ))}

              {chapter.test.quizzes.length > 0 && (
                <li>
                  <ChapterTestRow
                    chapter={chapter}
                    selected={chapter.id === selectedChapterId}
                    onSelectTest={onSelectTest}
                  />
                </li>
              )}
            </ul>
          </section>
        ))}
      </div>

      <Link
        to="/classroom"
        className="flex shrink-0 items-center gap-2 border-t border-line px-3.5 py-2.5 text-sm font-medium text-muted transition-colors hover:text-ink"
      >
        <ChevronRightIcon className="h-4 w-4 rotate-180" />
        Back to Your Courses
      </Link>
    </div>
  );
}

interface ChapterTestRowProps {
  readonly chapter: OutlineChapter;
  readonly selected: boolean;
  readonly onSelectTest: (chapterId: string) => void;
}

function ChapterTestRow({ chapter, selected, onSelectTest }: Readonly<ChapterTestRowProps>) {
  const { test } = chapter;
  const status: LessonStatus = test.complete ? 'complete' : test.locked ? 'locked' : 'open';
  return (
    <TocRow
      icon={<CheckIcon className="h-4 w-4" />}
      title="Chapter test"
      subtitle={`${test.passed}/${test.quizzes.length} correct`}
      status={status}
      selected={selected}
      onSelect={() => {
        onSelectTest(chapter.id);
      }}
    />
  );
}
