import type { PublicSeat } from '../../../src/shared/protocol';
import { bestLinkedRating, platformRatingTitle } from './platforms';
import type { SeatProfile } from './seatProfiles';

/** A seat's displayed rating and the tooltip explaining where it came from. */
export interface SeatRating {
  readonly value: number;
  readonly title: string;
}

/**
 * The rating shown beside a player's name. A linked platform rating wins,
 * then the historical rating recorded on an imported seat, then a bot's
 * level; null when the seat has none of them.
 */
export function seatRating(
  seat: Readonly<PublicSeat>,
  profile: Readonly<SeatProfile> | null = null
): SeatRating | null {
  const link = profile ? bestLinkedRating(profile.links ?? []) : null;
  if (link !== null && link.rating !== null) {
    return { value: link.rating, title: platformRatingTitle(link) };
  }
  if (seat.rating !== undefined) {
    return { value: seat.rating, title: `${seat.rating} rating from the imported game` };
  }
  if (seat.bot !== undefined) {
    return { value: seat.bot.rating, title: `${seat.bot.rating} bot rating` };
  }
  return null;
}
