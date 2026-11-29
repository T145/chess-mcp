import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { PublicProfile } from '../shared/protocol.js';
import type { PasswordHash } from './password.js';

const PROFILE_VERSION = 2;
const SAFE_ID = /^[\w-]{1,64}$/u;
const SESSION_HASH = /^[a-f0-9]{64}$/u;
const HEX = /^[a-f0-9]+$/u;

/** Serializable account including its credential hash; never sent to clients. */
export interface ProfileSnapshot {
  readonly version: 2;
  readonly profile: PublicProfile;
  readonly password: PasswordHash | null;
  /** Legacy token-only credential from pre-account profiles. */
  readonly tokenHash?: string;
}

/** One signed-in browser session. The key in the file is the token hash. */
export interface SessionRecord {
  readonly profileId: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface SessionsSnapshot {
  readonly version: 1;
  readonly sessions: Readonly<Record<string, SessionRecord>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseProfile(value: unknown): PublicProfile | null {
  if (!isRecord(value)) return null;
  const { id, username, name, createdAt, updatedAt } = value;
  if (typeof id !== 'string' || !SAFE_ID.test(id)) return null;
  if (typeof name !== 'string' || name.trim() === '') return null;
  if (username !== undefined && (typeof username !== 'string' || username.trim() === '')) {
    return null;
  }
  if (!isFiniteNumber(createdAt) || !isFiniteNumber(updatedAt)) return null;
  return {
    id,
    ...(typeof username === 'string' ? { username } : {}),
    name,
    createdAt,
    updatedAt
  };
}

/** Returns null when the field is absent, false when it is malformed. */
function parsePassword(value: unknown): PasswordHash | null | false {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) return false;
  const { salt, hash, n, r, p } = value;
  if (typeof salt !== 'string' || salt === '') return false;
  if (typeof hash !== 'string' || hash === '') return false;
  if (!HEX.test(salt) || !HEX.test(hash)) return false;
  if (!isFiniteNumber(n) || !isFiniteNumber(r) || !isFiniteNumber(p)) return false;
  // Bound the work factor read from disk so a corrupt file cannot hang sign-in.
  if (n < 1_024 || n > 1_048_576 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  return { salt, hash, n, r, p };
}

/** Validate an account file read from disk; null means the file is skipped. */
export function parseProfileSnapshot(value: unknown): ProfileSnapshot | null {
  if (!isRecord(value)) return null;

  const profile = parseProfile(value.profile);
  if (!profile) return null;

  // Version 1 was a token-only profile. Keep it loadable so old profiles do
  // not break startup, but it cannot be used for password sign-in.
  if (value.version === 1) {
    if (typeof value.tokenHash !== 'string' || value.tokenHash === '') return null;
    return { version: PROFILE_VERSION, profile, password: null, tokenHash: value.tokenHash };
  }

  if (value.version !== PROFILE_VERSION) return null;
  const password = parsePassword(value.password);
  if (password === false) return null;
  const tokenHash = typeof value.tokenHash === 'string' ? value.tokenHash : undefined;
  if (!password && !tokenHash) return null;

  return {
    version: PROFILE_VERSION,
    profile,
    password,
    ...(tokenHash ? { tokenHash } : {})
  };
}

/** Validate the persisted session index; null means it is ignored. */
export function parseSessionsSnapshot(value: unknown): SessionsSnapshot | null {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.sessions)) return null;

  const sessions: Record<string, SessionRecord> = {};
  for (const [tokenHash, raw] of Object.entries(value.sessions)) {
    if (!SESSION_HASH.test(tokenHash) || !isRecord(raw)) return null;
    const { profileId, createdAt, expiresAt } = raw;
    if (typeof profileId !== 'string' || !SAFE_ID.test(profileId)) return null;
    if (!isFiniteNumber(createdAt) || !isFiniteNumber(expiresAt)) return null;
    sessions[tokenHash] = { profileId, createdAt, expiresAt };
  }
  return { version: 1, sessions };
}


/**
 * One JSON file per account under `<dataDir>/profiles`, plus a
 * `<dataDir>/sessions.json` index of signed-in sessions. Writes are atomic and
 * failures are logged instead of thrown, matching game and course storage.
 */
export class ProfileStorage {
  readonly dataDir: string;
  private readonly profilesDir: string;
  private readonly sessionsFile: string;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.profilesDir = path.join(this.dataDir, 'profiles');
    this.sessionsFile = path.join(this.dataDir, 'sessions.json');
  }

  load(): ProfileSnapshot[] {
    let entries: string[];
    try {
      entries = readdirSync(this.profilesDir);
    } catch {
      return [];
    }

    const snapshots: ProfileSnapshot[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const file = path.join(this.profilesDir, entry);
      try {
        const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
        const snapshot = parseProfileSnapshot(parsed);
        if (snapshot) snapshots.push(snapshot);
        else console.warn(`Ignoring saved profile with an invalid format: ${file}`);
      } catch (error) {
        console.warn(`Ignoring unreadable saved profile ${file}:`, error);
      }
    }
    return snapshots;
  }

  save(snapshot: Readonly<ProfileSnapshot>): void {
    try {
      mkdirSync(this.profilesDir, { recursive: true });
      const file = this.fileFor(snapshot.profile.id);
      const temporary = `${file}.tmp`;
      writeFileSync(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
      renameSync(temporary, file);
    } catch (error) {
      console.error(`Failed to save profile ${snapshot.profile.id} to ${this.dataDir}:`, error);
    }
  }

  remove(id: string): void {
    try {
      rmSync(this.fileFor(id), { force: true });
    } catch (error) {
      console.error(`Failed to delete saved profile ${id} from ${this.dataDir}:`, error);
    }
  }

  loadSessions(): SessionsSnapshot | null {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.sessionsFile, 'utf8'));
      const snapshot = parseSessionsSnapshot(parsed);
      if (!snapshot) console.warn(`Ignoring sessions with an invalid format: ${this.sessionsFile}`);
      return snapshot;
    } catch {
      return null;
    }
  }

  saveSessions(snapshot: Readonly<SessionsSnapshot>): void {
    try {
      mkdirSync(this.dataDir, { recursive: true });
      const temporary = `${this.sessionsFile}.tmp`;
      writeFileSync(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
      renameSync(temporary, this.sessionsFile);
    } catch (error) {
      console.error(`Failed to save sessions to ${this.dataDir}:`, error);
    }
  }

  private fileFor(id: string): string {
    const safeId = SAFE_ID.test(id) ? id : encodeURIComponent(id);
    return path.join(this.profilesDir, `${safeId}.json`);
  }
}
