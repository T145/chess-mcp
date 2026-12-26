import { describe, expect, it } from 'vitest';

import type { PublicProfile } from '../../src/shared/protocol.js';
import type { StoredAccount } from '../../web/src/lib/account.js';
import { seatProfile } from '../../web/src/lib/seatProfiles.js';
import { publicGame } from './fixtures.js';

const PROFILE: PublicProfile = {
  id: 'profile-1',
  name: 'Alice',
  imageUrl: 'https://example.test/alice.png',
  createdAt: 1,
  updatedAt: 1,
  links: []
};

const ACCOUNT: StoredAccount = {
  id: 'profile-1',
  username: 'alice',
  name: 'Alice',
  imageUrl: null,
  links: []
};

const GAME = publicGame({
  seats: {
    white: { kind: 'human', name: 'Alice', profileId: PROFILE.id },
    black: { kind: 'human', name: 'Bob' }
  }
});

describe('resolving the account behind a seat', { tags: ['unit'] }, () => {
  it('prefers the loaded profile over the signed-in cache', () => {
    expect(seatProfile(GAME, 'white', { [PROFILE.id]: PROFILE }, ACCOUNT)).toBe(PROFILE);
  });

  it('falls back to the signed-in account when its profile is not loaded', () => {
    expect(seatProfile(GAME, 'white', {}, ACCOUNT)).toBe(ACCOUNT);
  });

  it('returns null for an unlinked seat or another signed-in account', () => {
    expect(seatProfile(GAME, 'black', { [PROFILE.id]: PROFILE }, ACCOUNT)).toBeNull();
    expect(seatProfile(GAME, 'white', {}, { ...ACCOUNT, id: 'other' })).toBeNull();
  });
});
