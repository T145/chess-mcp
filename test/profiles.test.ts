import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { describe, expect, it, vi } from 'vitest';

import { ProfileStore } from '../src/profiles/store.js';
import { ProfileStorage } from '../src/profiles/storage.js';
import { DATABASE_FILE, openDatabase } from '../src/database.js';
import { GameStore } from '../src/store.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'chess-mcp-profiles-'));
}

describe('ProfileStorage sessions', { tags: ['integration'] }, () => {
  it('treats a session that expires exactly now as expired', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    try {
      const storage = profiles.storage;
      expect(storage).not.toBeNull();
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const now = Date.now();

      storage?.insertSession({
        tokenHash: 'a'.repeat(64),
        profileId: alice.profile.id,
        createdAt: now - 1_000,
        expiresAt: now
      });
      storage?.insertSession({
        tokenHash: 'b'.repeat(64),
        profileId: alice.profile.id,
        createdAt: now - 1_000,
        expiresAt: now + 1
      });

      // Expiry is inclusive: a session whose expiresAt is exactly now has expired.
      storage?.deleteExpiredSessions(now);
      const tokens = storage?.loadSessions().map((session) => session.tokenHash) ?? [];
      expect(tokens).toContain('b'.repeat(64));
      expect(tokens).not.toContain('a'.repeat(64));
    } finally {
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('ProfileStorage rows', { tags: ['integration'] }, () => {
  const SAVED_AT = 1_767_355_200_000;

  function saveAccount(storage: Readonly<ProfileStorage>): void {
    storage.save({
      profile: {
        id: 'p1',
        name: 'Alice',
        imageUrl: null,
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT
      },
      password: { salt: 'salt', hash: 'hash', n: 1, r: 8, p: 1 }
    });
  }

  it('stores a profile that names no username under its display name', () => {
    const dir = tempDir();
    const storage = new ProfileStorage(dir);
    try {
      saveAccount(storage);

      expect(storage.load()[0]?.profile.username).toBe('alice');
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('round-trips a link and ignores a row for an unknown platform', () => {
    const dir = tempDir();
    const storage = new ProfileStorage(dir);
    let db: ReturnType<typeof openDatabase> | null = null;
    try {
      saveAccount(storage);
      storage.saveLink({
        profileId: 'p1',
        platform: 'lichess',
        username: 'DrNykterstein',
        rating: 3263,
        ratingType: 'bullet',
        avatarUrl: null,
        linkedAt: 1,
        updatedAt: 1
      });

      db = openDatabase(dir);
      db.prepare<[string, string, string, number, number]>(
        `INSERT INTO profile_links (profile_id, platform, username, linked_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run('p1', 'not-a-platform', 'ghost', 2, 2);

      expect(storage.loadLinks().map((link) => [link.platform, link.username])).toEqual([
        ['lichess', 'DrNykterstein']
      ]);

      storage.removeLink('p1', 'lichess');
      expect(storage.loadLinks()).toEqual([]);
    } finally {
      db?.close();
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deletes a session by token, by profile, and an account with its rows', () => {
    const dir = tempDir();
    const storage = new ProfileStorage(dir);
    try {
      saveAccount(storage);
      storage.insertSession({
        tokenHash: 'token-a',
        profileId: 'p1',
        createdAt: 1,
        expiresAt: 2
      });
      storage.insertSession({
        tokenHash: 'token-b',
        profileId: 'p1',
        createdAt: 1,
        expiresAt: 2
      });

      storage.deleteSession('token-a');
      expect(storage.loadSessions().map((session) => session.tokenHash)).toEqual(['token-b']);

      storage.deleteProfileSessions('p1');
      expect(storage.loadSessions()).toHaveLength(0);

      storage.remove('p1');
      expect(storage.load()).toHaveLength(0);
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('closes the database only once', () => {
    const dir = tempDir();
    const storage = new ProfileStorage(dir);
    try {
      storage.close();
      expect(() => {
        storage.close();
      }).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('ProfileStore accounts', { tags: ['integration'] }, () => {
  it('signs up, hashes the password, and starts a session', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    const db = openDatabase(dir);
    try {
      const alice = profiles.signup({
        username: ' Alice ',
        password: 'correct horse',
        name: 'Alice'
      });

      expect(alice.profile.id).toMatch(/^[a-f0-9]{8}$/u);
      expect(alice.profile.username).toBe('alice');
      expect(alice.profile.name).toBe('Alice');
      expect(alice.sessionToken).toMatch(/^[a-f0-9]{36}$/u);
      expect(profiles.sessionProfile(alice.sessionToken)?.id).toBe(alice.profile.id);

      const saved = db
        .prepare<[string], { username: string; password_hash: string }>(
          'SELECT username, password_hash FROM accounts WHERE id = ?'
        )
        .get(alice.profile.id);
      expect(saved?.username).toBe('alice');
      expect(saved?.password_hash).not.toContain('correct horse');
      expect(saved?.password_hash).toMatch(/^[a-f0-9]+$/u);

      const sessions = db
        .prepare<[], { token_hash: string }>('SELECT token_hash FROM sessions')
        .all();
      expect(sessions).toHaveLength(1);
      expect(sessions?.[0]?.token_hash).toMatch(/^[a-f0-9]{64}$/u);
      expect(sessions?.[0]?.token_hash).not.toBe(alice.sessionToken);
      expect(() => profiles.signup({ username: 'ALICE', password: 'another password' })).toThrow(
        /already taken/iu
      );
      expect(() => profiles.signup({ username: 'a', password: 'long enough' })).toThrow(
        /username must be/iu
      );
      expect(() => profiles.signup({ username: 'bob', password: 'short' })).toThrow(/at least 8/iu);
    } finally {
      db.close();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('signs in with the password and rejects bad credentials', () => {
    const profiles = new ProfileStore();
    profiles.signup({ username: 'alice', password: 'correct horse' });

    const signedIn = profiles.signin('ALICE', 'correct horse');
    expect(signedIn.profile.username).toBe('alice');
    expect(profiles.sessionProfile(signedIn.sessionToken)?.id).toBe(signedIn.profile.id);

    expect(() => profiles.signin('alice', 'wrong password')).toThrow(
      /invalid username or password/iu
    );
    expect(() => profiles.signin('nobody', 'correct horse')).toThrow(
      /invalid username or password/iu
    );

    profiles.signout(signedIn.sessionToken);
    expect(profiles.sessionProfile(signedIn.sessionToken)).toBeNull();
  });

  it('persists accounts and sessions across a restart', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    let reloaded: ProfileStore | null = null;
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });

      reloaded = new ProfileStore({ dataDir: dir });
      expect(reloaded.get(alice.profile.id).name).toBe('alice');
      // The session cookie keeps working after the server restarts.
      expect(reloaded.sessionProfile(alice.sessionToken)?.id).toBe(alice.profile.id);
      // And the password still works for a fresh sign-in.
      expect(reloaded.signin('alice', 'correct horse').profile.id).toBe(alice.profile.id);
    } finally {
      profiles.dispose();
      reloaded?.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renames the display name without changing the username', () => {
    const profiles = new ProfileStore();
    const alice = profiles.signup({ username: 'alice', password: 'correct horse', name: 'Alice' });

    const renamed = profiles.rename(alice.profile.id, '  Alice B  ');
    expect(renamed.name).toBe('Alice B');
    expect(renamed.username).toBe('alice');
    expect(profiles.signin('alice', 'correct horse').profile.name).toBe('Alice B');
  });

  it('stores a profile image and clears it again', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    let reloaded: ProfileStore | null = null;
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
    try {
      const alice = profiles.signup({
        username: 'alice',
        password: 'correct horse',
        name: 'Alice'
      });
      expect(alice.profile.imageUrl).toBeNull();

      const updated = profiles.update(alice.profile.id, { imageUrl: image });
      expect(updated.imageUrl).toBe(image);
      expect(updated.name).toBe('Alice');
      // Renaming keeps the image, and a remote URL replaces it.
      expect(profiles.update(alice.profile.id, { name: 'Alice B' }).imageUrl).toBe(image);
      expect(
        profiles.update(alice.profile.id, { imageUrl: 'https://example.com/me.png' }).imageUrl
      ).toBe('https://example.com/me.png');
      expect(() => profiles.update(alice.profile.id, { imageUrl: 'javascript:alert(1)' })).toThrow(
        /image must be/iu
      );

      reloaded = new ProfileStore({ dataDir: dir });
      expect(reloaded.get(alice.profile.id).imageUrl).toBe('https://example.com/me.png');
      expect(reloaded.signin('alice', 'correct horse').profile.imageUrl).toBe(
        'https://example.com/me.png'
      );
      expect(reloaded.update(alice.profile.id, { imageUrl: null }).imageUrl).toBeNull();
      expect(reloaded.get(alice.profile.id).imageUrl).toBeNull();

      // A save with no changes is a no-op: no rewrite, no updatedAt bump.
      const storage = reloaded.storage;
      expect(storage).not.toBeNull();
      const save = vi.spyOn(storage!, 'save');
      const unchanged = reloaded.update(alice.profile.id, { name: 'Alice B' });
      expect(save).not.toHaveBeenCalled();
      expect(unchanged.updatedAt).toBe(reloaded.get(alice.profile.id).updatedAt);
    } finally {
      profiles.dispose();
      reloaded?.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists linked platform accounts and falls back to their avatar', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    let reloaded: ProfileStore | null = null;
    const avatar = 'https://images.chesscomfiles.com/uploads/v1/user/15448422.png';
    try {
      const alice = profiles.signup({
        username: 'alice',
        password: 'correct horse',
        name: 'Alice'
      });
      expect(alice.profile.links).toEqual([]);

      const { profile: linked, link: stored } = profiles.setLink(alice.profile.id, {
        platform: 'chesscom',
        username: 'hikaru',
        rating: 3450,
        ratingType: 'blitz',
        avatarUrl: avatar,
        linkedAt: 1,
        updatedAt: 1
      });
      expect(linked.links).toHaveLength(1);
      expect(linked.links?.[0]?.username).toBe('hikaru');
      expect(linked.links?.[0]?.rating).toBe(3450);
      expect(stored).toEqual(linked.links?.[0]);
      // No picture of its own: the linked platform's avatar is the fallback.
      expect(linked.imageUrl).toBe(avatar);

      // A chosen picture wins over the platform avatar.
      const custom = profiles.update(alice.profile.id, {
        imageUrl: 'https://example.com/me.png'
      });
      expect(custom.imageUrl).toBe('https://example.com/me.png');
      expect(profiles.get(alice.profile.id).imageUrl).toBe('https://example.com/me.png');

      // A second platform keeps both links, and the links survive a restart.
      profiles.setLink(alice.profile.id, {
        platform: 'lichess',
        username: 'DrNykterstein',
        rating: 3263,
        ratingType: 'bullet',
        avatarUrl: null,
        linkedAt: 2,
        updatedAt: 2
      });
      reloaded = new ProfileStore({ dataDir: dir });
      expect(reloaded.links(alice.profile.id).map((link) => link.platform)).toEqual([
        'chesscom',
        'lichess'
      ]);
      expect(reloaded.get(alice.profile.id).links).toHaveLength(2);

      // Clearing the custom picture falls back to a linked avatar, and unlinking
      // the platform that supplied it leaves the profile without one.
      reloaded.update(alice.profile.id, { imageUrl: null });
      expect(reloaded.get(alice.profile.id).imageUrl).toBe(avatar);
      reloaded.removeLink(alice.profile.id, 'chesscom');
      expect(reloaded.get(alice.profile.id).imageUrl).toBeNull();
    } finally {
      profiles.dispose();
      reloaded?.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists the chosen piece theme per account', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    let reloaded: ProfileStore | null = null;
    try {
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const bob = profiles.signup({ username: 'bob', password: 'correct horse' });

      expect(profiles.pieceTheme(alice.profile.id)).toBeNull();
      expect(profiles.setPieceTheme(alice.profile.id, 'kiwen-suwi')).toBe('kiwen-suwi');
      expect(profiles.pieceTheme(alice.profile.id)).toBe('kiwen-suwi');
      // Another account keeps its own (unset) choice.
      expect(profiles.pieceTheme(bob.profile.id)).toBeNull();

      reloaded = new ProfileStore({ dataDir: dir });
      expect(reloaded.pieceTheme(alice.profile.id)).toBe('kiwen-suwi');
      expect(reloaded.pieceTheme(bob.profile.id)).toBeNull();

      expect(reloaded.setPieceTheme(alice.profile.id, null)).toBeNull();
      expect(reloaded.pieceTheme(alice.profile.id)).toBeNull();
    } finally {
      profiles.dispose();
      reloaded?.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('creates missing tables when user_version already matches', () => {
    const dir = tempDir();
    let db: ReturnType<typeof openDatabase> | null = null;
    try {
      // Simulate a partial rollout: the version was stamped, but the table was
      // never created (a dev watcher can restart between two schema edits).
      const seeded = new Database(path.join(dir, DATABASE_FILE));
      seeded.pragma('user_version = 6');
      seeded.close();

      db = openDatabase(dir);
      const tables = db
        .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => row.name);
      expect(tables).toContain('account_preferences');
      expect(tables).toContain('profile_links');
      expect(tables).toContain('accounts');
      expect(tables).toContain('puzzle_ratings');
      expect(tables).toContain('puzzle_attempts');
      expect(tables).toContain('puzzle_progress');
      expect(tables).toContain('puzzle_stats');
      expect(tables).toContain('game_coaches');
      expect(tables).toContain('coach_messages');

      expect(tables).toContain('saved_analyses');
      expect(tables).toContain('analysis_collections');
      expect(db.pragma('user_version', { simple: true })).toBe(12);
    } finally {
      db?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds the avatar column to a database created before avatars', () => {
    const dir = tempDir();
    let db: ReturnType<typeof openDatabase> | null = null;
    try {
      // The version-2 schema predates accounts.image_url.
      const seeded = new Database(path.join(dir, DATABASE_FILE));
      seeded.exec(`
        CREATE TABLE accounts (
          id            TEXT PRIMARY KEY,
          username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
          name          TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          password_n    INTEGER NOT NULL,
          password_r    INTEGER NOT NULL,
          password_p    INTEGER NOT NULL,
          created_at    INTEGER NOT NULL,
          updated_at    INTEGER NOT NULL
        );
      `);
      seeded.pragma('user_version = 2');
      seeded.close();

      db = openDatabase(dir);
      const columns = db
        .prepare<[], { name: string }>('PRAGMA table_info(accounts)')
        .all()
        .map((column) => column.name);
      expect(columns).toContain('image_url');
      expect(db.pragma('user_version', { simple: true })).toBe(12);
    } finally {
      db?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds the score column to a puzzle ledger created before partial credit', () => {
    const dir = tempDir();
    let db: ReturnType<typeof openDatabase> | null = null;
    try {
      // The ledger as it existed before a miss carried a completion fraction.
      const seeded = new Database(path.join(dir, DATABASE_FILE));
      seeded.exec(`
        CREATE TABLE accounts (
          id            TEXT PRIMARY KEY,
          username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
          name          TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          password_n    INTEGER NOT NULL,
          password_r    INTEGER NOT NULL,
          password_p    INTEGER NOT NULL,
          created_at    INTEGER NOT NULL,
          updated_at    INTEGER NOT NULL
        );
        CREATE TABLE puzzle_attempts (
          profile_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          puzzle_id     TEXT NOT NULL,
          puzzle_rating INTEGER NOT NULL,
          solved        INTEGER NOT NULL,
          before        INTEGER NOT NULL,
          after         INTEGER NOT NULL,
          delta         INTEGER NOT NULL,
          created_at    INTEGER NOT NULL,
          PRIMARY KEY (profile_id, puzzle_id)
        );
        INSERT INTO accounts VALUES ('p1','probe','Probe','salt','hash',1,1,1,1,1);
        INSERT INTO puzzle_attempts VALUES ('p1','x1',1200,1,1200,1220,20,1);
      `);
      seeded.pragma('user_version = 5');
      seeded.close();

      db = openDatabase(dir);
      const columns = db
        .prepare<[], { name: string }>('PRAGMA table_info(puzzle_attempts)')
        .all()
        .map((column) => column.name);
      expect(columns).toContain('score');

      // The binary outcome is the best available fraction for the old rows.
      const row = db.prepare<[], { score: number }>('SELECT score FROM puzzle_attempts').get();
      expect(row?.score).toBe(1);
      expect(db.pragma('user_version', { simple: true })).toBe(12);
    } finally {
      db?.close();

      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses one account session as the seat token across games', () => {
    const dir = tempDir();
    const profiles = new ProfileStore({ dataDir: dir });
    const store = new GameStore({ dataDir: dir, profiles });
    let restoredProfiles: ProfileStore | null = null;
    let restoredStore: GameStore | null = null;
    try {
      const alice = profiles.signup({
        username: 'alice',
        password: 'correct horse',
        name: 'Alice'
      });
      const bob = profiles.signup({ username: 'bob', password: 'correct horse', name: 'Bob' });

      const first = store.create({
        as: 'white',
        name: 'ignored',
        kind: 'human',
        profileId: alice.profile.id
      });
      expect(first.game.seats.white).toEqual({
        kind: 'human',
        name: 'Alice',
        profileId: alice.profile.id
      });
      store.join(first.game.id, 'black', 'ignored', 'human', bob.profile.id);

      // The session token plays White in the first game...
      expect(store.playerSeat(first.game.id, alice.sessionToken)).toBe('white');
      store.move(first.game.id, 'e4', alice.sessionToken);
      store.move(first.game.id, 'e5', bob.sessionToken);

      // ...and Black in a second game, without a new seat token.
      const second = store.create({
        as: 'black',
        name: 'ignored',
        kind: 'human',
        profileId: alice.profile.id
      });
      store.join(second.game.id, 'white', 'ignored', 'human', bob.profile.id);
      store.move(second.game.id, 'd4', bob.sessionToken);
      store.move(second.game.id, 'd5', alice.sessionToken);
      expect(store.getPublic(second.game.id).moves.map((move) => move.san)).toEqual(['d4', 'd5']);

      expect(
        store
          .gamesForProfile(alice.profile.id)
          .map((game) => game.id)
          .toSorted()
      ).toEqual([first.game.id, second.game.id].toSorted());

      // Another account's session maps to its own seat, not Alice's.
      expect(() => store.move(first.game.id, 'Nf3', bob.sessionToken)).toThrow(/white's turn/iu);
      expect(() => store.move(first.game.id, 'Nf3', 'not-a-token')).toThrow(/invalid seat token/iu);

      // The account link and the session both survive a restart.
      restoredProfiles = new ProfileStore({ dataDir: dir });
      restoredStore = new GameStore({ dataDir: dir, profiles: restoredProfiles });
      expect(restoredStore.getPublic(first.game.id).seats.white.profileId).toBe(alice.profile.id);
      expect(restoredStore.playerSeat(first.game.id, alice.sessionToken)).toBe('white');
    } finally {
      restoredStore?.dispose();
      restoredProfiles?.dispose();
      store.dispose();
      profiles.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses to occupy both seats with the same account', () => {
    const profiles = new ProfileStore();
    const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
    const store = new GameStore({ profiles });

    const created = store.create({
      as: 'white',
      name: 'Alice',
      kind: 'human',
      profileId: alice.profile.id
    });

    expect(() => store.join(created.game.id, 'black', 'Alice', 'human', alice.profile.id)).toThrow(
      /already holds the white seat/iu
    );
  });

  it('renames the piece-theme preference column without losing the choice', () => {
    const dir = tempDir();
    let db: ReturnType<typeof openDatabase> | null = null;
    try {
      // Version 6 stored the piece set in a plain `theme_id` column.
      const seeded = new Database(path.join(dir, DATABASE_FILE));
      seeded.exec(`
        CREATE TABLE accounts (
          id            TEXT PRIMARY KEY,
          username      TEXT NOT NULL UNIQUE,
          name          TEXT NOT NULL,
          image_url     TEXT,
          password_salt TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          password_n    INTEGER NOT NULL,
          password_r    INTEGER NOT NULL,
          password_p    INTEGER NOT NULL,
          created_at    INTEGER NOT NULL,
          updated_at    INTEGER NOT NULL
        );
        CREATE TABLE account_preferences (
          profile_id TEXT PRIMARY KEY,
          theme_id   TEXT,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO accounts VALUES ('alice', 'alice', 'Alice', NULL, 'salt', 'hash', 1, 8, 1, 1, 1);
        INSERT INTO account_preferences VALUES ('alice', 'kiwen-suwi', 1);
        PRAGMA user_version = 6;
      `);
      seeded.close();

      db = openDatabase(dir);
      const columns = db
        .prepare<[], { name: string }>('PRAGMA table_info(account_preferences)')
        .all()
        .map((column) => column.name);
      expect(columns).toContain('piece_theme_id');
      expect(columns).not.toContain('theme_id');

      const row = db
        .prepare<[], { piece_theme_id: string }>('SELECT piece_theme_id FROM account_preferences')
        .get();
      expect(row?.piece_theme_id).toBe('kiwen-suwi');
      expect(db.pragma('user_version', { simple: true })).toBe(12);
    } finally {
      db?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
