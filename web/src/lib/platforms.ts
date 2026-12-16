import { CHESS_PLATFORMS, PLATFORM_LABELS } from '../../../src/shared/platforms';
import type { ChessPlatform, ProfileLink } from '../../../src/shared/protocol';

/** The links a profile may carry, in display order. */
export const PLATFORMS: readonly {
  readonly id: ChessPlatform;
  readonly label: string;
}[] = CHESS_PLATFORMS.map((id) => ({ id, label: PLATFORM_LABELS[id] }));

export function platformLabel(platform: ChessPlatform): string {
  return PLATFORM_LABELS[platform];
}

/** The public profile page for a linked username. */
export function platformProfileUrl(platform: ChessPlatform, username: string): string {
  if (platform === 'chesscom') {
    return `https://www.chess.com/member/${encodeURIComponent(username)}`;
  }
  return `https://lichess.org/@/${encodeURIComponent(username)}`;
}

/** Tooltip text for a linked rating, shared by the profile and player cards. */
export function platformRatingTitle(link: Readonly<ProfileLink>): string {
  return `${link.rating ?? 'Unrated'} ${link.ratingType ?? 'rating'} on ${platformLabel(
    link.platform
  )}`;
}

/**
 * The link to show beside a username: the one with the highest published
 * rating, falling back to the first linked account when none is rated.
 */
export function bestLinkedRating(
  links: readonly ProfileLink[]
): ProfileLink | null {
  let best: ProfileLink | null = null;
  for (const link of links) {
    if (link.rating === null) continue;
    if (best === null || best.rating === null || link.rating > best.rating) best = link;
  }
  return best ?? links[0] ?? null;
}

