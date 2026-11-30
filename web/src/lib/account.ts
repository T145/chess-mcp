import type { PublicProfile } from '../../../src/shared/protocol';
import { setPlayerName } from './player';

const ACCOUNT_KEY = 'chess-mcp:account';

/** Cached account info for UI only; the session token lives in an HttpOnly cookie. */
export interface StoredAccount {
  readonly id: string;
  readonly username: string;
  readonly name: string;
  /** Avatar URL or uploaded data URL; null when the account has no picture. */
  readonly imageUrl: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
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
    // Accounts cached before avatars existed simply have no picture.
    return {
      id: parsed.id,
      username: parsed.username,
      name: parsed.name,
      imageUrl: typeof parsed.imageUrl === 'string' ? parsed.imageUrl : null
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
    imageUrl: profile.imageUrl ?? null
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
