import type { PublicProfile } from '../../../src/shared/protocol';
import { setPlayerName } from './player';

const ACCOUNT_KEY = 'chess-mcp:account';

/** Cached account info for UI only; the session token lives in an HttpOnly cookie. */
export interface StoredAccount {
  readonly id: string;
  readonly username: string;
  readonly name: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isStoredAccount(value: unknown): value is StoredAccount {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.username === 'string' &&
    typeof value.name === 'string'
  );
}

export function getAccount(): StoredAccount | null {
  try {
    const raw = window.localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isStoredAccount(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveAccount(profile: Readonly<PublicProfile>): StoredAccount {
  const account: StoredAccount = {
    id: profile.id,
    username: profile.username ?? '',
    name: profile.name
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
