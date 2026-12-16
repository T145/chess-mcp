import { openDatabase, type SqliteDatabase } from '../database.js';
import { isChessPlatform } from '../shared/platforms.js';
import type { ChessPlatform, ProfileLink, PublicProfile } from '../shared/protocol.js';
import type { PasswordHash } from './password.js';

/** Account data including the credential hash; never sent to clients. */
export interface StoredProfile {
  readonly profile: PublicProfile;
  readonly password: PasswordHash;
}

/** A signed-in session row; the database key is the token hash. */
export interface StoredSession {
  readonly tokenHash: string;
  readonly profileId: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

/** A linked platform account, keyed to the profile that owns it. */
export interface StoredProfileLink extends ProfileLink {
  readonly profileId: string;
}

/** One account's saved display preferences. */
export interface StoredPreference {
  readonly profileId: string;
  readonly pieceThemeId: string | null;
  readonly boardThemeId: string | null;
  readonly boardBackgroundId: string | null;
}

interface AccountRow {
  id: string;
  username: string;
  name: string;
  image_url: string | null;
  password_salt: string;
  password_hash: string;
  password_n: number;
  password_r: number;
  password_p: number;
  created_at: number;
  updated_at: number;
}

interface SessionRow {
  token_hash: string;
  profile_id: string;
  created_at: number;
  expires_at: number;
}

interface ProfileLinkRow {
  profile_id: string;
  platform: string;
  username: string;
  rating: number | null;
  rating_type: string | null;
  avatar_url: string | null;
  linked_at: number;
  updated_at: number;
}

interface PreferenceRow {
  profile_id: string;
  piece_theme_id: string | null;
  board_theme_id: string | null;
  board_background_id: string | null;
}

/**
 * SQLite repository for accounts and sessions. It owns the account/session
 * tables; game, course, and progress tables live in {@link GameStorage} and
 * the course repositories.
 */
export class ProfileStorage {
  readonly dataDir: string;
  private readonly db: SqliteDatabase;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.db = openDatabase(dataDir);
  }

  load(): StoredProfile[] {
    const rows = this.db
      .prepare<[], AccountRow>(
        `SELECT id, username, name, image_url, password_salt, password_hash,
                password_n, password_r, password_p, created_at, updated_at
         FROM accounts
         ORDER BY created_at ASC`
      )
      .all();
    return rows.map((row) => toStoredProfile(row));
  }

  save(record: Readonly<StoredProfile>): void {
    this.db
      .prepare<
        [
          string,
          string,
          string,
          string | null,
          string,
          string,
          number,
          number,
          number,
          number,
          number
        ]
      >(
        `INSERT INTO accounts (
           id, username, name, image_url, password_salt, password_hash,
           password_n, password_r, password_p, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           username = excluded.username,
           name = excluded.name,
           image_url = excluded.image_url,
           password_salt = excluded.password_salt,
           password_hash = excluded.password_hash,
           password_n = excluded.password_n,
           password_r = excluded.password_r,
           password_p = excluded.password_p,
           updated_at = excluded.updated_at`
      )
      .run(
        record.profile.id,
        record.profile.username ?? record.profile.name.toLowerCase(),
        record.profile.name,
        record.profile.imageUrl ?? null,
        record.password.salt,
        record.password.hash,
        record.password.n,
        record.password.r,
        record.password.p,
        record.profile.createdAt,
        record.profile.updatedAt
      );
  }

  remove(id: string): void {
    this.db.prepare<[string]>('DELETE FROM accounts WHERE id = ?').run(id);
  }

  loadSessions(): StoredSession[] {
    const rows = this.db
      .prepare<[], SessionRow>(
        'SELECT token_hash, profile_id, created_at, expires_at FROM sessions'
      )
      .all();
    return rows.map((row) => ({
      tokenHash: row.token_hash,
      profileId: row.profile_id,
      createdAt: row.created_at,
      expiresAt: row.expires_at
    }));
  }

  insertSession(session: Readonly<StoredSession>): void {
    this.db
      .prepare<[string, string, number, number]>(
        'INSERT INTO sessions (token_hash, profile_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
      )
      .run(session.tokenHash, session.profileId, session.createdAt, session.expiresAt);
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare<[string]>('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteExpiredSessions(now: number): void {
    this.db.prepare<[number]>('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  }

  deleteProfileSessions(profileId: string): void {
    this.db.prepare<[string]>('DELETE FROM sessions WHERE profile_id = ?').run(profileId);
  }

  loadLinks(): StoredProfileLink[] {
    const rows = this.db
      .prepare<[], ProfileLinkRow>(
        `SELECT profile_id, platform, username, rating, rating_type, avatar_url,
                linked_at, updated_at
         FROM profile_links
         ORDER BY linked_at ASC`
      )
      .all();
    const links: StoredProfileLink[] = [];
    for (const row of rows) {
      if (!isChessPlatform(row.platform)) continue;
      links.push({
        profileId: row.profile_id,
        platform: row.platform,
        username: row.username,
        rating: row.rating,
        ratingType: row.rating_type,
        avatarUrl: row.avatar_url,
        linkedAt: row.linked_at,
        updatedAt: row.updated_at
      });
    }
    return links;
  }

  /** Insert or replace one platform link, keeping the original linked_at. */
  saveLink(link: Readonly<StoredProfileLink>): void {
    this.db
      .prepare<
        [string, string, string, number | null, string | null, string | null, number, number]
      >(
        `INSERT INTO profile_links (
           profile_id, platform, username, rating, rating_type, avatar_url,
           linked_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, platform) DO UPDATE SET
           username = excluded.username,
           rating = excluded.rating,
           rating_type = excluded.rating_type,
           avatar_url = excluded.avatar_url,
           updated_at = excluded.updated_at`
      )
      .run(
        link.profileId,
        link.platform,
        link.username,
        link.rating,
        link.ratingType,
        link.avatarUrl,
        link.linkedAt,
        link.updatedAt
      );
  }

  removeLink(profileId: string, platform: ChessPlatform): void {
    this.db
      .prepare<[string, string]>('DELETE FROM profile_links WHERE profile_id = ? AND platform = ?')
      .run(profileId, platform);
  }

  loadPreferences(): StoredPreference[] {
    const rows = this.db
      .prepare<[], PreferenceRow>(
        `SELECT profile_id, piece_theme_id, board_theme_id, board_background_id
         FROM account_preferences`
      )
      .all();
    return rows.map((row) => ({
      profileId: row.profile_id,
      pieceThemeId: row.piece_theme_id,
      boardThemeId: row.board_theme_id,
      boardBackgroundId: row.board_background_id
    }));
  }

  /**
   * Write one account's display preferences. Every field is written together so
   * a single column cannot be blanked by a partial update.
   */
  savePreferences(preference: Readonly<StoredPreference>): void {
    this.db
      .prepare<[string, string | null, string | null, string | null, number]>(
        `INSERT INTO account_preferences (
           profile_id, piece_theme_id, board_theme_id, board_background_id, updated_at
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET
           piece_theme_id = excluded.piece_theme_id,
           board_theme_id = excluded.board_theme_id,
           board_background_id = excluded.board_background_id,
           updated_at = excluded.updated_at`
      )
      .run(
        preference.profileId,
        preference.pieceThemeId,
        preference.boardThemeId,
        preference.boardBackgroundId,
        Date.now()
      );
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}

function toStoredProfile(row: Readonly<AccountRow>): StoredProfile {
  return {
    profile: {
      id: row.id,
      username: row.username,
      name: row.name,
      imageUrl: row.image_url,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    },
    password: {
      salt: row.password_salt,
      hash: row.password_hash,
      n: row.password_n,
      r: row.password_r,
      p: row.password_p
    }
  };
}
