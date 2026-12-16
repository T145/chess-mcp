import { isRecord } from '../../../src/shared/guards';
import { isChessPlatform } from '../../../src/shared/platforms';
import type { ProfileLink, PublicProfile } from '../../../src/shared/protocol';
import { setPlayerName } from './player';

const ACCOUNT_KEY = 'chess-mcp:account';

/** Cached account info for UI only; the session token lives in an HttpOnly cookie. */
export interface StoredAccount {
  readonly id: string;
  readonly username: string;
  readonly name: string;
  /**
   * Avatar URL or uploaded data URL. A linked platform's picture is already
   * resolved by the server when the account has none of its own.
   */
  readonly imageUrl: string | null;
  /** Linked Chess.com / Lichess accounts, oldest link first. */
  readonly links: readonly ProfileLink[];
}

function isProfileLink(value: unknown): value is ProfileLink {
  if (!isRecord(value)) return false;
  return (
    isChessPlatform(value.platform) &&
    typeof value.username === 'string' &&
    (value.rating === null || typeof value.rating === 'number') &&
    (value.ratingType === null || typeof value.ratingType === 'string') &&
    (value.avatarUrl === null || typeof value.avatarUrl === 'string') &&
    typeof value.linkedAt === 'number' &&
    typeof value.updatedAt === 'number'
  );
}

/** Drop malformed entries so cached, hand-edited localStorage cannot break UI. */
function storedLinks(value: unknown): ProfileLink[] {
  const list: readonly unknown[] = Array.isArray(value) ? value : [];
  const links: ProfileLink[] = [];
  for (const entry of list) {
    if (isProfileLink(entry)) links.push(entry);
  }
  return links;
}

function isStoredAccount(value: unknown): value is StoredAccount {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.username === 'string' &&
    typeof value.name === 'string' &&
    (value.imageUrl === undefined ||
      value.imageUrl === null ||
      typeof value.imageUrl === 'string')
  );
}

export function getAccount(): StoredAccount | null {
  try {
    const raw = window.localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isStoredAccount(parsed)) return null;
    // Accounts cached before avatars or links existed simply have neither.
    return {
      id: parsed.id,
      username: parsed.username,
      name: parsed.name,
      imageUrl: typeof parsed.imageUrl === 'string' ? parsed.imageUrl : null,
      links: storedLinks(parsed.links)
    };
  } catch {
    return null;
  }
}

export function saveAccount(profile: Readonly<PublicProfile>): StoredAccount {
  const account: StoredAccount = {
    id: profile.id,
    username: profile.username ?? '',
    name: profile.name,
    imageUrl: profile.imageUrl ?? null,
    links: profile.links ?? []
  };
  try {
    window.localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
  } catch {
    // The session cookie still works when storage is unavailable.
  }
  setPlayerName(account.name);
  return account;
}

export function clearAccount(): void {
  try {
    window.localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    // Nothing else to clean up.
  }
}
