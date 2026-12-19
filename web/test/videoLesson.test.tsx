import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { VideoLesson } from '../../src/shared/course';
import { VideoLessonBody } from '../src/components/course/VideoLessonBody';

// Happy DOM logs every iframe navigation it refuses to make; the player URLs
// are asserted directly, so keep the test output clean.
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function lesson(provider: VideoLesson['provider'], url: string, channel?: string): VideoLesson {
  return {
    id: 'film',
    kind: 'video',
    title: 'Ruy Lopez documentary',
    intro: 'Watch the history.',
    provider,
    url,
    ...(channel === undefined ? {} : { channel })
  };
}

describe('a video lesson', { tags: ['component'] }, () => {
  it('embeds a YouTube video in the privacy-enhanced player and links to it', () => {
    render(
      <VideoLessonBody
        lesson={lesson('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Chess School')}
      />
    );

    expect(screen.getByText('Watch the history.')).toBeTruthy();
    expect(screen.getByText('YouTube · Chess School')).toBeTruthy();
    const frame = screen.getByTitle('Ruy Lopez documentary');
    expect(frame.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(frame.getAttribute('allowfullscreen')).not.toBeNull();
    const link = screen.getByRole('link', { name: 'Watch on YouTube' });
    expect(link.getAttribute('href')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('passes the page hostname to the Twitch and Kick players', () => {
    const { rerender } = render(
      <VideoLessonBody
        lesson={lesson('twitch', 'https://www.twitch.tv/chessexplained', 'Chessexplained')}
      />
    );
    expect(screen.getByTitle('Ruy Lopez documentary').getAttribute('src')).toBe(
      `https://player.twitch.tv/?channel=chessexplained&parent=${window.location.hostname}&autoplay=false`
    );
    expect(screen.getByText('Twitch · Chessexplained')).toBeTruthy();

    rerender(<VideoLessonBody lesson={lesson('kick', 'https://kick.com/xqc', 'xQc')} />);
    expect(screen.getByTitle('Ruy Lopez documentary').getAttribute('src')).toBe(
      'https://player.kick.com/xqc'
    );
    expect(screen.getByText('Kick · xQc')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Watch on Kick' }).getAttribute('href')).toBe(
      'https://kick.com/xqc'
    );
  });

  it('says so when a stored URL can no longer be embedded', () => {
    render(<VideoLessonBody lesson={lesson('youtube', 'https://example.com/not-a-video')} />);
    expect(screen.getByText('This video could not be embedded.')).toBeTruthy();
  });
});
