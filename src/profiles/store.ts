import { AuthError } from '../authError.js';
import { UserError } from '../errors.js';
import { generateGameId } from '../ids.js';
import {
  PROFILE_IMAGE_MAX_LENGTH,
  type ChessPlatform,
  type ProfileLink,
  type PublicProfile,
  type UpdateProfileRequest
} from '../shared/protocol.js';
import { cleanDisplayName } from '../shared/text.js';
import { hashToken, newToken } from '../tokens.js';
import { hashPassword, verifyPassword } from './password.js';
import { ProfileStorage, type StoredProfile } from './storage.js';

interface ProfileStoreOptions {
  /** Directory for saved accounts and sessions. Omit or null for memory only. */
  readonly dataDir?: string | null;
}

interface SignupOptions {
  readonly username: string;
  readonly password: string;
  /** Display name; defaults to the username. */
  readonly name?: string;
}

interface AccountAuth {
  readonly profile: PublicProfile;
  /** Opaque session token; returned once and stored hashed on the server. */
  readonly sessionToken: string;
}

const MAX_PROFILES = 200;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_.-]{2,23}$/u;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;

/** The display preferences an account can save, all optional. */
interface StoredPreferenceValues {
  readonly pieceThemeId: string | null;
  readonly boardThemeId: string | null;
  readonly boardBackgroundId: string | null;
}

const EMPTY_PREFERENCES: StoredPreferenceValues = {
  pieceThemeId: null,
  boardThemeId: null,
  boardBackgroundId: null
};

interface SessionRecord {
  readonly profileId: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

/** Accept a remote avatar URL or an uploaded image data URL; null clears it. */
function cleanImageUrl(value: string | null): string | null {
  if (value === null) return null;
  const url = value.trim();
  if (url.length === 0) return null;
  if (url.length > PROFILE_IMAGE_MAX_LENGTH) {
    throw new UserError('Profile images must be 256 KB or smaller.');
  }
  if (url.startsWith('data:image/')) return url;

  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return url;
  } catch {
    // Fall through to the shared error below.
  }
  throw new UserError('Profile image must be an http(s) URL or an uploaded image.');
}

function copyLink(link: Readonly<ProfileLink>): ProfileLink {
  return {
    platform: link.platform,
    username: link.username,
    rating: link.rating,
    ratingType: link.ratingType,
    avatarUrl: link.avatarUrl,
    linkedAt: link.linkedAt,
    updatedAt: link.updatedAt
  };
}

/**
 * The public shape of an account. A linked platform's avatar is a fallback for
 * an account that has not picked a picture of its own.
 */
function copyProfile(
  profile: Readonly<PublicProfile>,
  links: readonly ProfileLink[] = []
): PublicProfile {
  const platformAvatar =
    links.find((link) => link.avatarUrl !== null && link.avatarUrl !== '')?.avatarUrl ?? null;
  return {
    id: profile.id,
    username: profile.username,
    name: profile.name,
    imageUrl: profile.imageUrl ?? platformAvatar,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    links: links.map((link) => copyLink(link))
  };
}

/**
 * Local accounts with username/password sign-in. Passwords are salted and
 * scrypt-hashed. Accounts and sessions are persisted in SQLite; this class
 * keeps hot in-memory indexes for lookups and broadcasts.
 */
export class ProfileStore {
  private readonly profiles = new Map<string, StoredProfile>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly preferences = new Map<string, StoredPreferenceValues>();
  private readonly linked = new Map<string, ProfileLink[]>();
  readonly storage: ProfileStorage | null;

  constructor(options: Readonly<ProfileStoreOptions> = {}) {
    this.storage = options.dataDir ? new ProfileStorage(options.dataDir) : null;
    this.restore();
  }

  get(id: string): PublicProfile {
    const snapshot = this.entry(id);
    return this.profileView(snapshot);
  }

  /** Close the SQLite connection. */
  dispose(): void {
    this.storage?.close();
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
      name: cleanDisplayName(requestedName, username),
      imageUrl: null,
      createdAt: now,
      updatedAt: now
    };
    const snapshot: StoredProfile = {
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
      profile: this.profileView(snapshot),
      sessionToken: this.issueSession(snapshot.profile.id)
    };
  }

  /** End a session. Unknown tokens are ignored so sign-out is idempotent. */
  signout(token: string): void {
    if (!token) return;
    const key = hashToken(token);
    if (this.sessions.delete(key)) this.storage?.deleteSession(key);
  }

  /** Resolve a session token to the signed-in account. */
  sessionProfile(token: string): PublicProfile | null {
    if (!token) return null;
    const key = hashToken(token);
    const record = this.sessions.get(key);
    if (!record) return null;

    if (record.expiresAt <= Date.now()) {
      this.sessions.delete(key);
      this.storage?.deleteSession(key);
      return null;
    }

    const snapshot = this.profiles.get(record.profileId);
    return snapshot ? this.profileView(snapshot) : null;
  }

  /** Change the account's display name and/or avatar. */
  update(id: string, input: Readonly<UpdateProfileRequest>): PublicProfile {
    const snapshot = this.entry(id);
    const name =
      input.name === undefined ? snapshot.profile.name : cleanDisplayName(input.name, 'Player');
    const imageUrl =
      input.imageUrl === undefined
        ? (snapshot.profile.imageUrl ?? null)
        : cleanImageUrl(input.imageUrl);

    // A save that changes nothing should not rewrite the row or bump
    // `updatedAt`, which also decides which account is evicted at the cap.
    if (name === snapshot.profile.name && imageUrl === (snapshot.profile.imageUrl ?? null)) {
      return this.profileView(snapshot);
    }

    const profile: PublicProfile = { ...snapshot.profile, name, imageUrl, updatedAt: Date.now() };
    const next: StoredProfile = { ...snapshot, profile };
    this.profiles.set(profile.id, next);
    this.persist(next);
    return this.profileView(next);
  }

  rename(id: string, name: string): PublicProfile {
    return this.update(id, { name });
  }

  /**
   * The piece theme saved for an account, or null when it has none.
   */
  pieceTheme(id: string): string | null {
    return this.savedPreference(this.entry(id).profile.id).pieceThemeId;
  }

  /** Save an account's piece theme; null clears the saved choice. */
  setPieceTheme(id: string, pieceThemeId: string | null): string | null {
    this.savePreference(this.entry(id).profile.id, { pieceThemeId });
    return pieceThemeId;
  }

  /** The board theme saved for an account, or null when it has none. */
  boardTheme(id: string): string | null {
    return this.savedPreference(this.entry(id).profile.id).boardThemeId;
  }

  /** Save an account's board theme; null clears the saved choice. */
  setBoardTheme(id: string, boardThemeId: string | null): string | null {
    this.savePreference(this.entry(id).profile.id, { boardThemeId });
    return boardThemeId;
  }

  /** Linked Chess.com / Lichess accounts, oldest link first. */
  links(id: string): ProfileLink[] {
    return this.linksFor(this.entry(id).profile.id).map((link) => copyLink(link));
  }

  /**
   * Save a platform lookup. Re-linking the same platform refreshes the rating
   * and avatar but keeps the original linkedAt. Returns the updated profile and
   * the link as stored, so no caller has to find the link it just wrote.
   */
  setLink(id: string, link: Readonly<ProfileLink>): { profile: PublicProfile; link: ProfileLink } {
    const snapshot = this.entry(id);
    const profileId = snapshot.profile.id;
    const existing = this.linked.get(profileId) ?? [];
    const next: ProfileLink = {
      platform: link.platform,
      username: link.username,
      rating: link.rating,
      ratingType: link.ratingType,
      avatarUrl: link.avatarUrl,
      linkedAt: existing.find((entry) => entry.platform === link.platform)?.linkedAt ?? Date.now(),
      updatedAt: Date.now()
    };
    const links = [...existing.filter((entry) => entry.platform !== link.platform), next].toSorted(
      (a, b) => a.linkedAt - b.linkedAt
    );

    // Linking is account activity, so the profile cannot be evicted for being
    // idle immediately after a successful lookup.
    const profile: PublicProfile = { ...snapshot.profile, updatedAt: Date.now() };
    const updated: StoredProfile = { ...snapshot, profile };
    this.profiles.set(profileId, updated);
    this.linked.set(profileId, links);
    this.persist(updated);
    this.storage?.saveLink({ profileId, ...next });
    return { profile: this.profileView(updated), link: copyLink(next) };
  }

  /** Remove a platform link, and its fallback avatar, from an account. */
  removeLink(id: string, platform: ChessPlatform): PublicProfile {
    const snapshot = this.entry(id);
    const profileId = snapshot.profile.id;
    const existing = this.linked.get(profileId) ?? [];
    const links = existing.filter((entry) => entry.platform !== platform);
    if (links.length === existing.length) return this.profileView(snapshot);

    if (links.length === 0) this.linked.delete(profileId);
    else this.linked.set(profileId, links);
    this.storage?.removeLink(profileId, platform);
    return this.profileView(snapshot);
  }

  private linksFor(profileId: string): ProfileLink[] {
    return this.linked.get(profileId) ?? [];
  }

  private profileView(snapshot: Readonly<StoredProfile>): PublicProfile {
    return copyProfile(snapshot.profile, this.linksFor(snapshot.profile.id));
  }

  /** The backdrop saved for an account, or null when it has none. */
  background(id: string): string | null {
    return this.savedPreference(this.entry(id).profile.id).boardBackgroundId;
  }

  /** Save an account's backdrop; null clears the saved choice. */
  setBackground(id: string, boardBackgroundId: string | null): string | null {
    this.savePreference(this.entry(id).profile.id, { boardBackgroundId });
    return boardBackgroundId;
  }

  private savedPreference(profileId: string): StoredPreferenceValues {
    return this.preferences.get(profileId) ?? EMPTY_PREFERENCES;
  }

  /** Merge one preference into the account's row and persist the whole row. */
  private savePreference(profileId: string, patch: Partial<StoredPreferenceValues>): void {
    const next = { ...this.savedPreference(profileId), ...patch };
    this.preferences.set(profileId, next);
    this.storage?.savePreferences({ profileId, ...next });
  }

  /** Resolve a session token to its account; this is GameStore's token hook. */
  profileForToken(token: string): PublicProfile | null {
    return this.sessionProfile(token);
  }

  private issueSession(profileId: string, now: number = Date.now()): string {
    const token = newToken();
    const tokenHash = hashToken(token);
    const record: SessionRecord = {
      profileId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS
    };
    this.sessions.set(tokenHash, record);
    this.storage?.insertSession({ tokenHash, ...record });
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

  private findByUsername(username: string): StoredProfile | null {
    for (const snapshot of this.profiles.values()) {
      if (snapshot.profile.username === username) return snapshot;
    }
    return null;
  }

  private entry(id: string): StoredProfile {
    const key = id.trim().toLowerCase();
    const snapshot = this.profiles.get(key);
    if (!snapshot) {
      throw new UserError(`Profile not found: ${id}. Create an account first.`);
    }
    return snapshot;
  }

  private persist(snapshot: Readonly<StoredProfile>): void {
    this.storage?.save(snapshot);
  }

  private restore(): void {
    if (!this.storage) return;
    for (const snapshot of this.storage.load()) {
      if (this.profiles.has(snapshot.profile.id)) continue;
      this.profiles.set(snapshot.profile.id, snapshot);
    }

    const now = Date.now();
    this.storage.deleteExpiredSessions(now);
    for (const saved of this.storage.loadSessions()) {
      if (saved.expiresAt <= now) continue;
      if (!this.profiles.has(saved.profileId)) continue;
      this.sessions.set(saved.tokenHash, {
        profileId: saved.profileId,
        createdAt: saved.createdAt,
        expiresAt: saved.expiresAt
      });
    }

    for (const saved of this.storage.loadPreferences()) {
      if (!this.profiles.has(saved.profileId)) continue;
      const values: StoredPreferenceValues = {
        pieceThemeId: saved.pieceThemeId,
        boardThemeId: saved.boardThemeId,
        boardBackgroundId: saved.boardBackgroundId
      };
      if (
        values.pieceThemeId === null &&
        values.boardThemeId === null &&
        values.boardBackgroundId === null
      ) {
        continue;
      }
      this.preferences.set(saved.profileId, values);
    }

    for (const saved of this.storage.loadLinks()) {
      if (!this.profiles.has(saved.profileId)) continue;
      const links = this.linked.get(saved.profileId) ?? [];
      links.push({
        platform: saved.platform,
        username: saved.username,
        rating: saved.rating,
        ratingType: saved.ratingType,
        avatarUrl: saved.avatarUrl,
        linkedAt: saved.linkedAt,
        updatedAt: saved.updatedAt
      });
      this.linked.set(
        saved.profileId,
        links.toSorted((a, b) => a.linkedAt - b.linkedAt)
      );
    }

    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    if (this.profiles.size < MAX_PROFILES) return;

    const victim = [...this.profiles.values()].toSorted(
      (a, b) => a.profile.updatedAt - b.profile.updatedAt
    )[0];
    if (!victim) return;

    const id = victim.profile.id;
    this.profiles.delete(id);
    this.preferences.delete(id);
    this.linked.delete(id);
    this.storage?.remove(id);
    for (const [key, record] of this.sessions) {
      if (record.profileId === id) this.sessions.delete(key);
    }
  }
}

export type ProfileRoutes = Pick<
  ProfileStore,
  | 'get'
  | 'signup'
  | 'signin'
  | 'signout'
  | 'sessionProfile'
  | 'update'
  | 'rename'
  | 'pieceTheme'
  | 'setPieceTheme'
  | 'boardTheme'
  | 'setBoardTheme'
  | 'background'
  | 'setBackground'
  | 'links'
  | 'setLink'
  | 'removeLink'
  | 'profileForToken'
>;
