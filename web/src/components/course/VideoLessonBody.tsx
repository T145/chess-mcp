/* oxlint-disable react/iframe-missing-sandbox -- third-party player origins may pair allow-scripts with allow-same-origin */
import type { VideoLesson } from '../../../../src/shared/course';
import { videoEmbedUrl, videoProviderLabel, videoSourceLabel } from '../../../../src/shared/video';

interface VideoLessonBodyProps {
  readonly lesson: VideoLesson;
}

/** A video lesson: the provider's embedded player plus a link to watch at source. */
export function VideoLessonBody({ lesson }: Readonly<VideoLessonBodyProps>) {
  const label = videoProviderLabel(lesson.provider);
  const attribution = videoSourceLabel(lesson.provider, lesson.channel);
  const embed = videoEmbedUrl(lesson.provider, lesson.url, window.location.hostname);

  return (
    <div className="space-y-3.5">
      {lesson.intro && <p className="leading-6">{lesson.intro}</p>}
      <p className="text-xs font-medium text-muted">{attribution}</p>
      {embed ? (
        <div className="overflow-hidden rounded-xl border border-line bg-black">
          <iframe
            className="aspect-video w-full"
            src={embed}
            title={lesson.title}
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      ) : (
        <p className="rounded-xl border border-line bg-panel-2 p-3 text-sm">
          This video could not be embedded.
        </p>
      )}
      <a
        href={lesson.url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-block text-sm font-medium text-accent-strong underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
      >
        Watch on {label}
      </a>
    </div>
  );
}
