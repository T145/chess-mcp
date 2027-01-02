import { mkdirSync } from 'node:fs';
import path from 'node:path';

import Database from 'better-sqlite3';

export type SqliteDatabase = Database.Database;

export const DATABASE_FILE = 'chess-mcp.db';

const SCHEMA_VERSION = 12;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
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

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS account_preferences (
  profile_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  piece_theme_id   TEXT,
  board_theme_id TEXT,
  board_background_id TEXT,
  updated_at INTEGER NOT NULL
);

-- Linked Chess.com / Lichess accounts. The platform's rating and avatar are
-- cached so a profile read does not have to wait on a remote API.
CREATE TABLE IF NOT EXISTS profile_links (
  profile_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  platform    TEXT NOT NULL,
  username    TEXT NOT NULL,
  rating      INTEGER,
  rating_type TEXT,
  avatar_url  TEXT,
  linked_at   INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (profile_id, platform)
);
CREATE INDEX IF NOT EXISTS profile_links_profile_idx ON profile_links(profile_id);

CREATE TABLE IF NOT EXISTS games (
  id         TEXT PRIMARY KEY,
  snapshot   TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS games_updated_idx ON games(updated_at DESC);

CREATE TABLE IF NOT EXISTS reviews (
  game_id    TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  summary    TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS courses (
  id         TEXT PRIMARY KEY,
  snapshot   TEXT NOT NULL,
  status     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS courses_updated_idx ON courses(updated_at DESC);

CREATE TABLE IF NOT EXISTS course_progress (
  course_id  TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (course_id, learner_id)
);
CREATE INDEX IF NOT EXISTS course_progress_learner_idx
  ON course_progress(learner_id);

CREATE TABLE IF NOT EXISTS puzzles (
  id           TEXT PRIMARY KEY,
  fen          TEXT NOT NULL,
  moves        TEXT NOT NULL,
  solver       TEXT NOT NULL,
  rating       INTEGER NOT NULL,
  themes       TEXT NOT NULL,
  opening_tags TEXT NOT NULL DEFAULT '',
  game_url     TEXT,
  setup_move   TEXT,
  source       TEXT NOT NULL,
  title        TEXT,
  published_at INTEGER,
  image_url    TEXT,
  source_url   TEXT,
  popularity   INTEGER NOT NULL DEFAULT 0,
  plays        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS puzzles_rating_idx ON puzzles(rating);
CREATE INDEX IF NOT EXISTS puzzles_source_idx ON puzzles(source);

-- Signed-in puzzle ratings. The ledger deliberately has no FK to
-- puzzles(id): the index is wiped and re-imported on updates, and rated
-- attempts must survive a reimport.
CREATE TABLE IF NOT EXISTS puzzle_ratings (
  profile_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  rating     INTEGER NOT NULL,
  games      INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS puzzle_attempts (
  profile_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  puzzle_id     TEXT NOT NULL,
  puzzle_rating INTEGER NOT NULL,
  solved        INTEGER NOT NULL,
  score         REAL NOT NULL,
  before        INTEGER NOT NULL,
  after         INTEGER NOT NULL,
  delta         INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (profile_id, puzzle_id)
);

-- How far each account has legitimately advanced in a puzzle. The move checker
-- reads this frontier so a client cannot jump to the end of a solution, and the
-- rating therefore scores verified progress. Like the ledger above, it has no
-- FK to puzzles(id) so it survives a re-import.
CREATE TABLE IF NOT EXISTS puzzle_progress (
  profile_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  puzzle_id  TEXT NOT NULL,
  step       INTEGER NOT NULL,
  hints      INTEGER NOT NULL DEFAULT 0,
  step_hints INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, puzzle_id)
);

-- Solved/attempted/streak counters for signed-in solvers. Anonymous play keeps
-- the same counters in the browser's localStorage; a row here follows the
-- account to any browser and cascades when the account is deleted.
CREATE TABLE IF NOT EXISTS puzzle_stats (
  profile_id  TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  solved      INTEGER NOT NULL DEFAULT 0,
  attempted   INTEGER NOT NULL DEFAULT 0,
  streak      INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL
);

-- Settled puzzle attempts per account, newest last. Deliberately has no FK to
-- puzzles(id) so history survives the index being wiped and re-imported.
CREATE TABLE IF NOT EXISTS puzzle_history (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  puzzle_id     TEXT NOT NULL,
  puzzle_rating INTEGER,
  themes        TEXT NOT NULL DEFAULT '',
  solved        INTEGER NOT NULL,
  score         REAL NOT NULL,
  steps         INTEGER NOT NULL,
  hints         INTEGER NOT NULL DEFAULT 0,
  rating_delta  INTEGER,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS puzzle_history_profile_idx
  ON puzzle_history(profile_id, created_at DESC);

-- Days whose Chess.com daily puzzle the account solved. Kept beside history so
-- clearing attempt history does not erase the daily calendar's check marks.
CREATE TABLE IF NOT EXISTS puzzle_daily_done (
  profile_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day          TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, day)
);

-- A coach attached to a game: its personality profile and when it joined. The
-- config is a JSON document; rows cascade when the game is deleted.
CREATE TABLE IF NOT EXISTS game_coaches (
  game_id    TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  config     TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- The chat transcript between the player and the LLM coach, oldest first.
CREATE TABLE IF NOT EXISTS coach_messages (
  id         TEXT PRIMARY KEY,
  game_id    TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  role       TEXT NOT NULL,
  text       TEXT NOT NULL,
  ply        INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS coach_messages_game_idx ON coach_messages(game_id, created_at);

-- Collections that group saved analyses; deleting one leaves its analyses
-- uncollected.
CREATE TABLE IF NOT EXISTS analysis_collections (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Analysis lines saved from the analysis board. The moves column is a JSON
-- array of { uci, san } objects replayed from the start_fen position.
CREATE TABLE IF NOT EXISTS saved_analyses (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  start_fen     TEXT NOT NULL,
  moves         TEXT NOT NULL,
  collection_id TEXT REFERENCES analysis_collections(id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
`;

/**
 * Open the app database under the data directory. One process may open several
 * connections to the same file; WAL mode keeps readers and the single writer
 * from blocking each other.
 */
export function openDatabase(dataDir: string): SqliteDatabase {
  const directory = path.resolve(dataDir);
  mkdirSync(directory, { recursive: true });

  const db = new Database(path.join(directory, DATABASE_FILE));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  migrate(db);
  return db;
}

function migrate(db: Readonly<SqliteDatabase>): void {
  const current = db.pragma('user_version', { simple: true });
  const version = typeof current === 'number' ? current : 0;
  if (version > SCHEMA_VERSION) {
    throw new Error(
      `Database schema version ${version} is newer than this server supports (${SCHEMA_VERSION}).`
    );
  }

  // Every statement in SCHEMA is idempotent (CREATE ... IF NOT EXISTS), so it
  // is applied on every open rather than only when user_version is behind. That
  // repairs databases stamped with a version whose tables were never created
  // (for example a watcher restarting between two schema edits) and makes a
  // crash mid-migration harmless.
  db.transaction(() => {
    db.exec(SCHEMA);
    addMissingColumns(db);
    if (version < SCHEMA_VERSION) db.pragma(`user_version = ${SCHEMA_VERSION}`);
  })();
}

/**
 * `CREATE TABLE IF NOT EXISTS` cannot add a column to an existing table, so
 * columns introduced after the first schema are added here for older databases.
 */
function addMissingColumns(db: Readonly<SqliteDatabase>): void {
  const accountColumns = db
    .prepare<[], { name: string }>('PRAGMA table_info(accounts)')
    .all()
    .map((column) => column.name);
  if (!accountColumns.includes('image_url')) {
    db.exec('ALTER TABLE accounts ADD COLUMN image_url TEXT');
  }

  const attemptColumns = db
    .prepare<[], { name: string }>('PRAGMA table_info(puzzle_attempts)')
    .all()
    .map((column) => column.name);
  if (attemptColumns.length > 0 && !attemptColumns.includes('score')) {
    // The partial-credit release backfilled the fraction from the binary outcome.
    db.exec('ALTER TABLE puzzle_attempts ADD COLUMN score REAL NOT NULL DEFAULT 0');
    db.exec('UPDATE puzzle_attempts SET score = solved');
  }

  const progressColumns = db
    .prepare<[], { name: string }>('PRAGMA table_info(puzzle_progress)')
    .all()
    .map((column) => column.name);
  if (progressColumns.length > 0 && !progressColumns.includes('hints')) {
    db.exec('ALTER TABLE puzzle_progress ADD COLUMN hints INTEGER NOT NULL DEFAULT 0');
  }
  if (progressColumns.length > 0 && !progressColumns.includes('step_hints')) {
    db.exec('ALTER TABLE puzzle_progress ADD COLUMN step_hints INTEGER NOT NULL DEFAULT 0');
  }

  // Chess.com puzzles carry a title, publish time, image, and page URL that
  // Lichess rows leave null.
  const puzzleColumns = db
    .prepare<[], { name: string }>('PRAGMA table_info(puzzles)')
    .all()
    .map((column) => column.name);
  if (puzzleColumns.length > 0 && !puzzleColumns.includes('title')) {
    db.exec('ALTER TABLE puzzles ADD COLUMN title TEXT');
  }
  if (puzzleColumns.length > 0 && !puzzleColumns.includes('published_at')) {
    db.exec('ALTER TABLE puzzles ADD COLUMN published_at INTEGER');
  }
  if (puzzleColumns.length > 0 && !puzzleColumns.includes('image_url')) {
    db.exec('ALTER TABLE puzzles ADD COLUMN image_url TEXT');
  }
  if (puzzleColumns.length > 0 && !puzzleColumns.includes('source_url')) {
    db.exec('ALTER TABLE puzzles ADD COLUMN source_url TEXT');
  }
  if (puzzleColumns.length > 0 && !puzzleColumns.includes('popularity')) {
    db.exec('ALTER TABLE puzzles ADD COLUMN popularity INTEGER NOT NULL DEFAULT 0');
  }
  if (puzzleColumns.length > 0 && !puzzleColumns.includes('plays')) {
    db.exec('ALTER TABLE puzzles ADD COLUMN plays INTEGER NOT NULL DEFAULT 0');
  }

  // Board themes and drop backdrops arrived after the first preference column.
  const preferenceColumns = db
    .prepare<[], { name: string }>('PRAGMA table_info(account_preferences)')
    .all()
    .map((column) => column.name);
  // The piece theme used to be plain `theme_id`; rename it in place so the
  // choice a player already saved survives the rename.
  if (preferenceColumns.includes('theme_id') && !preferenceColumns.includes('piece_theme_id')) {
    db.exec('ALTER TABLE account_preferences RENAME COLUMN theme_id TO piece_theme_id');
    preferenceColumns[preferenceColumns.indexOf('theme_id')] = 'piece_theme_id';
  }
  if (preferenceColumns.length > 0 && !preferenceColumns.includes('piece_theme_id')) {
    db.exec('ALTER TABLE account_preferences ADD COLUMN piece_theme_id TEXT');
  }
  if (preferenceColumns.length > 0 && !preferenceColumns.includes('board_theme_id')) {
    db.exec('ALTER TABLE account_preferences ADD COLUMN board_theme_id TEXT');
  }
  if (preferenceColumns.length > 0 && !preferenceColumns.includes('board_background_id')) {
    db.exec('ALTER TABLE account_preferences ADD COLUMN board_background_id TEXT');
  }

  // Collections arrived after the first saved-analysis table.
  const analysisColumns = db
    .prepare<[], { name: string }>('PRAGMA table_info(saved_analyses)')
    .all()
    .map((column) => column.name);
  if (analysisColumns.length > 0 && !analysisColumns.includes('collection_id')) {
    db.exec(
      'ALTER TABLE saved_analyses ADD COLUMN collection_id TEXT REFERENCES analysis_collections(id) ON DELETE SET NULL'
    );
  }
}
