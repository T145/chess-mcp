import type { VideoProvider } from './course.js';

/**
 * Video URL handling for video lessons, shared by the authoring validator and
 * the web player. Authors paste a watch URL; validation stores its canonical
 * form, and the player turns that into the provider's iframe URL.
 */
export interface VideoSource {
  readonly provider: VideoProvider;
  /** Canonical watch URL on the provider's site. */
  readonly url: string;
  /** Twitch login or Kick slug for a live channel stream. */
  readonly channel?: string;
  /** YouTube video id, Twitch VOD id, or Kick VOD id. */
  readonly video?: string;
}

const PROVIDER_LABELS: Readonly<Record<VideoProvider, string>> = {
  youtube: 'YouTube',
  twitch: 'Twitch',
  kick: 'Kick'
};

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be'
]);
const TWITCH_HOSTS = new Set(['twitch.tv', 'www.twitch.tv', 'm.twitch.tv']);
const KICK_HOSTS = new Set(['kick.com', 'www.kick.com', 'm.kick.com']);

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/u;
const TWITCH_LOGIN = /^[A-Za-z0-9_]{3,25}$/u;
const TWITCH_VOD = /^\d{1,20}$/u;
const KICK_SLUG = /^[A-Za-z0-9_-]{2,30}$/u;
const KICK_VOD = /^[A-Za-z0-9-]{8,64}$/u;

/** Site sections that look like channel names but are not. */
const TWITCH_RESERVED = new Set([
  'directory',
  'downloads',
  'following',
  'inventory',
  'jobs',
  'p',
  'products',
  'search',
  'settings',
  'subscriptions',
  'turbo',
  'videos',
  'wallet'
]);
const KICK_RESERVED = new Set([
  'browse',
  'categories',
  'community',
  'dashboard',
  'following',
  'help',
  'legal',
  'search',
  'settings',
  'video',
  'videos'
]);

export function isVideoProvider(value: unknown): value is VideoProvider {
  return value === 'youtube' || value === 'twitch' || value === 'kick';
}

export function videoProviderLabel(provider: VideoProvider): string {
  return PROVIDER_LABELS[provider];
}

/**
 * How a video lesson is credited beside its icon and player: the platform, and
 * the channel or publisher when one is known ("YouTube · Chess School").
 */
export function videoSourceLabel(provider: VideoProvider, channel?: string): string {
  const label = videoProviderLabel(provider);
  return channel === undefined || channel.length === 0 ? label : `${label} · ${channel}`;
}

/** Parse a pasted URL (scheme optional); null when it is not http(s). */
function readUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/iu.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

function pathParts(parsed: Readonly<URL>): string[] {
  return parsed.pathname
    .split('/')
    .filter((part) => part.length > 0)
    .map((part) => decodeURIComponent(part));
}

function youtubeSource(parsed: Readonly<URL>): VideoSource | null {
  if (!YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  const parts = pathParts(parsed);
  const host = parsed.hostname.toLowerCase();
  let id: string | undefined;
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    id = parts[0];
  } else if (parts[0] === 'watch') {
    id = parsed.searchParams.get('v') ?? undefined;
  } else if (parts[0] === 'live' || parts[0] === 'embed' || parts[0] === 'shorts') {
    id = parts[1];
  }
  if (id === undefined || !YOUTUBE_ID.test(id)) return null;
  return { provider: 'youtube', url: `https://www.youtube.com/watch?v=${id}`, video: id };
}

function twitchSource(parsed: Readonly<URL>): VideoSource | null {
  if (!TWITCH_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  const parts = pathParts(parsed);
  const first = parts[0]?.toLowerCase();
  if (first === undefined) return null;
  if (first === 'videos') {
    const id = parts[1];
    if (id === undefined || parts.length !== 2 || !TWITCH_VOD.test(id)) return null;
    return { provider: 'twitch', url: `https://www.twitch.tv/videos/${id}`, video: id };
  }
  if (parts.length !== 1 || !TWITCH_LOGIN.test(first) || TWITCH_RESERVED.has(first)) return null;
  return { provider: 'twitch', url: `https://www.twitch.tv/${first}`, channel: first };
}

function kickSource(parsed: Readonly<URL>): VideoSource | null {
  if (!KICK_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  const parts = pathParts(parsed);
  const slug = parts[0]?.toLowerCase();
  if (slug === undefined || !KICK_SLUG.test(slug) || KICK_RESERVED.has(slug)) return null;
  if (parts[1] === 'videos') {
    const id = parts[2];
    if (id === undefined || parts.length !== 3 || !KICK_VOD.test(id)) return null;
    return {
      provider: 'kick',
      url: `https://kick.com/${slug}/videos/${id}`,
      channel: slug,
      video: id
    };
  }
  if (parts.length !== 1) return null;
  return { provider: 'kick', url: `https://kick.com/${slug}`, channel: slug };
}

/**
 * Read a watch URL for `provider`: a YouTube video (watch, youtu.be, live,
 * embed, or shorts URL), a Twitch channel or VOD, or a Kick channel or VOD.
 * Returns the canonical watch URL and the ids the embed needs, or null when the
 * URL is not that provider's (or names no channel/video).
 */
export function parseVideoUrl(provider: VideoProvider, input: string): VideoSource | null {
  const parsed = readUrl(input);
  if (!parsed) return null;
  if (provider === 'youtube') return youtubeSource(parsed);
  if (provider === 'twitch') return twitchSource(parsed);
  return kickSource(parsed);
}

/**
 * The iframe URL for a stored video lesson. `parentHost` is the page's
 * hostname: Twitch's player refuses to start unless `parent` matches the site
 * embedding it.
 */
export function videoEmbedUrl(
  provider: VideoProvider,
  url: string,
  parentHost: string
): string | null {
  const source = parseVideoUrl(provider, url);
  if (!source) return null;
  if (source.provider === 'youtube' && source.video !== undefined) {
    return `https://www.youtube-nocookie.com/embed/${source.video}`;
  }
  if (source.provider === 'twitch') {
    const parent = encodeURIComponent(parentHost);
    if (source.video !== undefined) {
      return `https://player.twitch.tv/?video=v${source.video}&parent=${parent}&autoplay=false`;
    }
    if (source.channel !== undefined) {
      return `https://player.twitch.tv/?channel=${encodeURIComponent(source.channel)}&parent=${parent}&autoplay=false`;
    }
    return null;
  }
  if (source.channel !== undefined) {
    const query = source.video === undefined ? '' : `?video=${encodeURIComponent(source.video)}`;
    return `https://player.kick.com/${encodeURIComponent(source.channel)}${query}`;
  }
  return null;
}
