import { useEffect, useMemo, useState } from 'react';

import type { PublicGame, PublicProfile } from '../../../src/shared/protocol';
import { api } from './api';

export type SeatProfiles = Readonly<Record<string, PublicProfile>>;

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

