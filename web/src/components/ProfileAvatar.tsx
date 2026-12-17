import { useState } from 'react';

import { UserIcon } from './Icons';

interface ProfileAvatarProps {
  readonly name: string;
  /** Remote avatar URL or an uploaded data URL; null shows the fallback. */
  readonly imageUrl?: string | null;
  /** Sizing and typography classes; the shape is always a circle. */
  readonly className?: string;
}

/**
 * Circular account avatar. A broken image falls back to the display-name
 * initial (or a generic user glyph when there is no name yet).
 */
export function ProfileAvatar({
  name,
  imageUrl = null,
  className = 'h-9 w-9 text-xs'
}: ProfileAvatarProps) {
  // Remember which URL failed instead of a boolean, so a newly picked image is
  // retried without an effect that resets state on every prop change.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const src = imageUrl !== null && imageUrl !== '' && imageUrl !== brokenUrl ? imageUrl : null;
  const initial = name.trim().charAt(0).toUpperCase();

  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-panel-2 font-semibold text-ink ${className}`}
    >
      {src === null ? (
        initial ? (
          <span aria-hidden>{initial}</span>
        ) : (
          <UserIcon className="h-1/2 w-1/2 text-muted" />
        )
      ) : (
        <img
          src={src}
          alt=""
          className="h-full w-full object-cover"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            setBrokenUrl(src);
          }}
        />
      )}
    </span>
  );
}
