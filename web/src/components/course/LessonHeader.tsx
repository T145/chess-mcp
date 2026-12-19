import type { Lesson } from '../../../../src/shared/course';
import { assertNever } from '../../../../src/shared/guards';
import { videoProviderLabel } from '../../../../src/shared/video';

interface LessonHeaderProps {
  readonly lesson: Lesson;
  readonly locked: boolean;
  readonly doneSteps: number;
  readonly totalSteps: number;
  readonly correctQuestions: number;
  readonly totalQuestions: number;
}

interface KindAndProgress {
  readonly kind: string;
  readonly progress: string;
  /** False for a practice set, whose progress line is already its question score. */
  readonly showQuestionScore: boolean;
}

function describeLesson(props: Readonly<LessonHeaderProps>): KindAndProgress {
  const { lesson, locked, correctQuestions, totalQuestions } = props;
  switch (lesson.kind) {
    case 'informational':
      return {
        kind: 'Info',
        progress: locked
          ? 'Locked'
          : `Reading · ${lesson.citations.length} source${lesson.citations.length === 1 ? '' : 's'}`,
        showQuestionScore: true
      };
    case 'video':
      return {
        kind: 'Video',
        progress: locked ? 'Locked' : `Video · ${videoProviderLabel(lesson.provider)}`,
        showQuestionScore: true
      };
    case 'practice':
      return {
        kind: 'Practice',
        progress: locked
          ? 'Locked'
          : totalQuestions === 0
            ? 'No questions yet'
            : `${correctQuestions}/${totalQuestions} correct`,
        showQuestionScore: false
      };
    case 'interactive':
      return {
        kind: 'Interactive',
        progress: locked ? 'Locked' : `${props.doneSteps}/${props.totalSteps} steps`,
        showQuestionScore: true
      };
    default:
      return assertNever(lesson);
  }
}

/** The open lesson's title, kind chip, and progress line. */
export function LessonHeader(props: Readonly<LessonHeaderProps>) {
  const { kind, progress, showQuestionScore } = describeLesson(props);
  const { lesson, correctQuestions, totalQuestions } = props;
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-line px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{lesson.title}</p>
        <p className="truncate text-xs text-muted">{progress}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <span className="chip">{kind}</span>
        {showQuestionScore && totalQuestions > 0 && (
          <span className="chip">
            {correctQuestions}/{totalQuestions}
          </span>
        )}
      </div>
    </div>
  );
}
