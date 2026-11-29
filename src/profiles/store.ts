import { AuthError } from '../authError.js';
import { UserError } from '../errors.js';
import { generateGameId } from '../ids.js';
import type { PublicProfile } from '../shared/protocol.js';
import { hashToken, newToken } from '../tokens.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  ProfileStorage,
  type ProfileSnapshot,
  type SessionRecord,
  type SessionsSnapshot
} from './storage.js';

export interface ProfileStoreOptions {
  /** Directory for saved accounts and sessions. Omit or null for memory only. */
  readonly dataDir?: string | null;
}

export interface SignupOptions {
  readonly username: string;
  readonly password: string;
  /** Display name; defaults to the username. */
  readonly name?: string;
}

export interface AccountAuth {
  readonly profile: PublicProfile;
  /** Opaque session token; returned once and stored hashed on the server. */
  readonly sessionToken: string;
}

const MAX_PROFILES = 200;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_.-]{2,23}$/u;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;

function cleanName(name: string | undefined, fallback = 'Player'): string {
  const trimmed = name?.trim().slice(0, 40);
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

function copyProfile(profile: Readonly<PublicProfile>): PublicProfile {
  return {
    id: profile.id,
    ...(profile.username === undefined ? {} : { username: profile.username }),
    name: profile.name,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt
  };
}

/**
 * Local accounts with username/password sign-in. Passwords are salted and
 * scrypt-hashed; only session token hashes are stored. The store also keeps
 * legacy token-only profiles loadable for games saved before accounts existed.
 */
export class ProfileStore {
  private readonly profiles = new Map<string, ProfileSnapshot>();
  private readonly sessions = new Map<string, SessionRecord>();
  readonly storage: ProfileStorage | null;

  constructor(options: Readonly<ProfileStoreOptions> = {}) {
    this.storage = options.dataDir ? new ProfileStorage(options.dataDir) : null;
    this.restore();
  }

  get(id: string): PublicProfile {
    return copyProfile(this.entry(id).profile);
  }

  /** Create an account and sign it in. */
  signup(options: Readonly<SignupOptions>): AccountAuth {
    const username = this.cleanUsername(options.username);
    const password = this.cleanPassword(options.password);
    if (this.findByUsername(username)) {
      throw new UserError(`Username "${username}" is already taken.`);
    }

    this.evictIfNeeded();
    const id = generateGameId((candidate) => this.profiles.has(candidate));
    const now = Date.now();
    const requestedName = options.name?.trim();
    const profile: PublicProfile = {
      id,
      username,
      name: cleanName(requestedName, username),
      createdAt: now,
      updatedAt: now
    };
    const snapshot: ProfileSnapshot = {
      version: 2,
      profile,
      password: hashPassword(password)
    };
    this.profiles.set(id, snapshot);
    this.persist(snapshot);
    return { profile: copyProfile(profile), sessionToken: this.issueSession(id, now) };
  }

  /** Verify a username/password pair and start a session. */
  signin(usernameInput: string, password: string): AccountAuth {
    const username = usernameInput.trim().toLowerCase();
    const snapshot = username ? this.findByUsername(username) : null;
    if (!snapshot?.password || !verifyPassword(password, snapshot.password)) {
      // Same message for unknown user and wrong password.
      throw new AuthError('Invalid username or password.');
    }
    return {
      profile: copyProfile(snapshot.profile),
      sessionToken: this.issueSession(snapshot.profile.id)
    };
  }

  /** End a session. Unknown tokens are ignored so sign-out is idempotent. */
  signout(token: string): void {
    if (!token) return;
    if (this.sessions.delete(hashToken(token))) this.persistSessions();
  }

  /** Resolve a session token to the signed-in account. */
  sessionProfile(token: string): PublicProfile | null {
    if (!token) return null;
    const key = hashToken(token);
    const record = this.sessions.get(key);
    if (!record) return null;

    if (record.expiresAt <= Date.now()) {
      this.sessions.delete(key);
      this.persistSessions();
      return null;
    }

    const snapshot = this.profiles.get(record.profileId);
    return snapshot ? copyProfile(snapshot.profile) : null;
  }

  rename(id: string, name: string): PublicProfile {
    const snapshot = this.entry(id);
    const profile: PublicProfile = {
      ...snapshot.profile,
      name: cleanName(name),
      updatedAt: Date.now()
    };
    const next: ProfileSnapshot = { ...snapshot, profile };
    this.profiles.set(profile.id, next);
    this.persist(next);
    return copyProfile(profile);
  }

  /**
   * Resolve a session token, or a legacy profile token, to its profile. This is
   * the hook GameStore uses, so an account token works as a seat token in every
   * game where the account holds a seat.
   */
  profileForToken(token: string): PublicProfile | null {
    const session = this.sessionProfile(token);
    if (session) return session;

    const hash = hashToken(token);
    for (const snapshot of this.profiles.values()) {
      if (snapshot.tokenHash === hash) return copyProfile(snapshot.profile);
    }
    return null;
  }

  private issueSession(profileId: string, now: number = Date.now()): string {
    const token = newToken();
    this.sessions.set(hashToken(token), {
      profileId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS
    });
    this.persistSessions();
    return token;
  }

  private cleanUsername(value: string): string {
    const username = value.trim().toLowerCase();
    if (!USERNAME_PATTERN.test(username)) {
      throw new UserError(
        'Username must be 3-24 characters: lowercase letters, digits, ".", "_", or "-", starting with a letter or digit.'
      );
    }
    return username;
  }

  private cleanPassword(value: string): string {
    if (value.length < PASSWORD_MIN) {
      throw new UserError(`Password must be at least ${PASSWORD_MIN} characters.`);
    }
    if (value.length > PASSWORD_MAX) {
      throw new UserError(`Password must be at most ${PASSWORD_MAX} characters.`);
    }
    return value;
  }

  private findByUsername(username: string): ProfileSnapshot | null {
    for (const snapshot of this.profiles.values()) {
      if (snapshot.profile.username === username) return snapshot;
    }
    return null;
  }

  private entry(id: string): ProfileSnapshot {
    const key = id.trim().toLowerCase();
    const snapshot = this.profiles.get(key);
    if (!snapshot) {
      throw new UserError(`Profile not found: ${id}. Create an account first.`);
    }
    return snapshot;
  }

  private persist(snapshot: Readonly<ProfileSnapshot>): void {
    this.storage?.save(snapshot);
  }

  private persistSessions(): void {
    if (!this.storage) return;
    const sessions: Record<string, SessionRecord> = {};
    for (const [key, record] of this.sessions) sessions[key] = { ...record };
    const snapshot: SessionsSnapshot = { version: 1, sessions };
    this.storage.saveSessions(snapshot);
  }

  private restore(): void {
    if (!this.storage) return;
    for (const snapshot of this.storage.load()) {
      if (this.profiles.has(snapshot.profile.id)) continue;
      this.profiles.set(snapshot.profile.id, snapshot);
    }

    const now = Date.now();
    const saved = this.storage.loadSessions();
    if (saved) {
      for (const [key, record] of Object.entries(saved.sessions)) {
        if (record.expiresAt <= now) continue;
        if (!this.profiles.has(record.profileId)) continue;
        this.sessions.set(key, { ...record });
      }
      this.persistSessions();
    }

    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    if (this.profiles.size < MAX_PROFILES) return;

    const victim = [...this.profiles.values()].toSorted(
      (a, b) => a.profile.updatedAt - b.profile.updatedAt
    )[0];
    if (!victim) return;

    this.profiles.delete(victim.profile.id);
    this.storage?.remove(victim.profile.id);
    let changed = false;
    for (const [key, record] of this.sessions) {
      if (record.profileId !== victim.profile.id) continue;
      this.sessions.delete(key);
      changed = true;
    }
    if (changed) this.persistSessions();
  }
}

export type ProfileRoutes = Pick<
  ProfileStore,
  'get' | 'signup' | 'signin' | 'signout' | 'sessionProfile' | 'rename' | 'profileForToken'
>;

