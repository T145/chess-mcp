import { useEffect, useMemo, useState } from 'react';

import type { Color, ProfileLink, PublicGame, PublicProfile } from '../../../src/shared/protocol';
import type { StoredAccount } from './account';
import { api } from './api';

export type SeatProfiles = Readonly<Record<string, PublicProfile>>;

/** The account picture and linked ratings a seat can draw from. */
export interface SeatProfile {
  readonly imageUrl?: string | null;
  readonly links?: readonly ProfileLink[];
}

/**
 * The account behind a seat: the loaded profile first, then the signed-in
 * cache, which already holds the viewer's own picture and links.
 */
export function seatProfile(
  game: Readonly<PublicGame>,
  color: Color,
  profiles: SeatProfiles,
  account: StoredAccount | null
): SeatProfile | null {
  const id = game.seats[color].profileId;
  if (!id) return null;
  const loaded = profiles[id];
  if (loaded) return loaded;
  return account?.id === id ? account : null;
}

/**
 * Resolve the profiles behind a game's seats so the player cards can show the
 * account picture and linked platform rating. The game feed carries only the
 * profile id; the summary endpoint keeps this from shipping every game a
 * profile owns.
 */
export function useSeatProfiles(game: Readonly<PublicGame>): SeatProfiles {
  const whiteId = game.seats.white.profileId;
  const blackId = game.seats.black.profileId;
  const ids = useMemo(() => {
    const distinct = new Set<string>();
    if (whiteId) distinct.add(whiteId);
    if (blackId) distinct.add(blackId);
    return [...distinct].toSorted();
  }, [whiteId, blackId]);
  const [profiles, setProfiles] = useState<SeatProfiles>({});

  useEffect(() => {
    if (ids.length === 0) return () => {};
    let active = true;
    void Promise.all(
      ids.map(async (id) => {
        try {
          const { profile } = await api.getProfileSummary(id);
          return [id, profile] as const;
        } catch {
          // A seat can outlive its account after eviction; the card keeps the name.
          return null;
        }
      })
    )
      .then((entries) => {
        if (!active) return entries;
        setProfiles((current) => {
          const patch: Record<string, PublicProfile> = {};
          for (const entry of entries) {
            if (!entry) continue;
            const [id, profile] = entry;
            if (current[id]?.updatedAt !== profile.updatedAt) patch[id] = profile;
          }
          return Object.keys(patch).length === 0 ? current : { ...current, ...patch };
        });
        return entries;
      })
      .catch(() => {
        // Keep whatever profiles were already loaded.
      });
    return () => {
      active = false;
    };
  }, [ids]);

  return profiles;
}
