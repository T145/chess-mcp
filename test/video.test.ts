import { describe, expect, it } from 'vitest';

import {
  parseVideoUrl,
  videoEmbedUrl,
  videoProviderLabel,
  videoSourceLabel
} from '../src/shared/video.js';

const YOUTUBE_ID = 'dQw4w9WgXcQ';
const KICK_VOD = '1234abcd-0000-4000-8000-1234567890ab';

describe('video lesson URLs', { tags: ['unit'] }, () => {
  it('reads every YouTube watch form into one canonical URL and embed', () => {
    const forms = [
      `https://www.youtube.com/watch?v=${YOUTUBE_ID}&t=42s`,
      `https://youtu.be/${YOUTUBE_ID}`,
      `youtu.be/${YOUTUBE_ID}`,
      `https://www.youtube.com/live/${YOUTUBE_ID}`,
      `https://www.youtube.com/shorts/${YOUTUBE_ID}`
    ];
    for (const form of forms) {
      const source = parseVideoUrl('youtube', form);
      expect(source).toEqual({
        provider: 'youtube',
        url: `https://www.youtube.com/watch?v=${YOUTUBE_ID}`,
        video: YOUTUBE_ID
      });
      expect(videoEmbedUrl('youtube', source?.url ?? '', '127.0.0.1')).toBe(
        `https://www.youtube-nocookie.com/embed/${YOUTUBE_ID}`
      );
    }

    expect(parseVideoUrl('youtube', 'https://www.youtube.com/@agadmator')).toBeNull();
    expect(parseVideoUrl('youtube', 'https://www.twitch.tv/chessexplained')).toBeNull();
    expect(parseVideoUrl('youtube', 'ftp://youtu.be/dQw4w9WgXcQ')).toBeNull();
  });

  it('embeds Twitch channels and VODs with the page host as parent', () => {
    const channel = parseVideoUrl('twitch', 'https://www.twitch.tv/Chessexplained');
    expect(channel).toEqual({
      provider: 'twitch',
      url: 'https://www.twitch.tv/chessexplained',
      channel: 'chessexplained'
    });
    expect(videoEmbedUrl('twitch', channel?.url ?? '', '127.0.0.1')).toBe(
      'https://player.twitch.tv/?channel=chessexplained&parent=127.0.0.1&autoplay=false'
    );

    const vod = parseVideoUrl('twitch', 'twitch.tv/videos/123456789');
    expect(vod).toEqual({
      provider: 'twitch',
      url: 'https://www.twitch.tv/videos/123456789',
      video: '123456789'
    });
    expect(videoEmbedUrl('twitch', vod?.url ?? '', 'localhost')).toBe(
      'https://player.twitch.tv/?video=v123456789&parent=localhost&autoplay=false'
    );

    // Directory pages are not channels.
    expect(parseVideoUrl('twitch', 'https://www.twitch.tv/directory')).toBeNull();
    expect(parseVideoUrl('twitch', 'https://www.twitch.tv/videos')).toBeNull();
  });

  it('embeds Kick channels live and VODs with their video id', () => {
    const channel = parseVideoUrl('kick', 'https://kick.com/xQc');
    expect(channel).toEqual({
      provider: 'kick',
      url: 'https://kick.com/xqc',
      channel: 'xqc'
    });
    expect(videoEmbedUrl('kick', channel?.url ?? '', '127.0.0.1')).toBe(
      'https://player.kick.com/xqc'
    );

    const vod = parseVideoUrl('kick', `https://www.kick.com/xqc/videos/${KICK_VOD}`);
    expect(vod).toEqual({
      provider: 'kick',
      url: `https://kick.com/xqc/videos/${KICK_VOD}`,
      channel: 'xqc',
      video: KICK_VOD
    });
    expect(videoEmbedUrl('kick', vod?.url ?? '', '127.0.0.1')).toBe(
      `https://player.kick.com/xqc?video=${KICK_VOD}`
    );

    expect(parseVideoUrl('kick', 'https://kick.com/categories')).toBeNull();
    expect(parseVideoUrl('kick', 'https://kick.com/xqc/videos')).toBeNull();
  });

  it('names the provider and refuses an embed URL that no longer parses', () => {
    expect(videoProviderLabel('youtube')).toBe('YouTube');
    expect(videoProviderLabel('twitch')).toBe('Twitch');
    expect(videoProviderLabel('kick')).toBe('Kick');
    expect(videoSourceLabel('youtube', 'Chess School')).toBe('YouTube · Chess School');
    expect(videoSourceLabel('twitch', 'Chessfactor')).toBe('Twitch · Chessfactor');
    expect(videoSourceLabel('kick')).toBe('Kick');
    expect(videoEmbedUrl('youtube', 'https://example.com/video', 'localhost')).toBeNull();
  });
});
