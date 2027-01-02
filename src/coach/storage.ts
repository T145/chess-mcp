import path from 'node:path';

import { openDatabase, type SqliteDatabase } from '../database.js';
import type { CoachConfig, CoachMessage } from '../shared/coach.js';
import { isFiniteNumber, isRecord } from '../shared/guards.js';

interface CoachRow {
  readonly game_id: string;
  readonly config: string;
  readonly updated_at: number;
}

interface MessageRow {
  readonly id: string;
  readonly game_id: string;
  readonly role: string;
  readonly text: string;
  readonly ply: number | null;
  readonly created_at: number;
}

/** A coach row as stored, before the service keeps it in memory. */
export interface StoredCoach {
  readonly gameId: string;
  readonly config: CoachConfig;
}

/** A chat row as stored, tagged with the game it belongs to. */
export interface StoredCoachMessage extends CoachMessage {
  readonly gameId: string;
}

/** Rebuild a coach config from its JSON column; null when the row is corrupt. */
function parseConfig(raw: string): CoachConfig | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { personalityId, name, avatar, tagline, systemPrompt, attachedAt } = value;
  const personality =
    personalityId === null ? null : typeof personalityId === 'string' ? personalityId : undefined;
  if (
    personality === undefined ||
    typeof name !== 'string' ||
    typeof avatar !== 'string' ||
    typeof tagline !== 'string' ||
    typeof systemPrompt !== 'string' ||
    !isFiniteNumber(attachedAt)
  ) {
    return null;
  }
  return { personalityId: personality, name, avatar, tagline, systemPrompt, attachedAt };
}

function toStoredMessage(row: Readonly<MessageRow>): StoredCoachMessage | null {
  if (row.role !== 'coach' && row.role !== 'player') return null;
  return {
    gameId: row.game_id,
    id: row.id,
    role: row.role,
    text: row.text,
    ply: row.ply,
    createdAt: row.created_at
  };
}

/** SQLite repository for attached coaches and their chat transcripts. */
export class CoachStorage {
  private readonly db: SqliteDatabase;

  constructor(dataDir: string) {
    this.db = openDatabase(path.resolve(dataDir));
  }

  loadCoaches(): StoredCoach[] {
    const rows = this.db
      .prepare<[], CoachRow>('SELECT game_id, config, updated_at FROM game_coaches')
      .all();
    const coaches: StoredCoach[] = [];
    for (const row of rows) {
      const config = parseConfig(row.config);
      if (config) coaches.push({ gameId: row.game_id, config });
    }
    return coaches;
  }

  saveCoach(gameId: string, config: Readonly<CoachConfig>, updatedAt: number): void {
    this.db
      .prepare<[string, string, number]>(
        `INSERT INTO game_coaches (game_id, config, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(game_id) DO UPDATE SET
           config = excluded.config,
           updated_at = excluded.updated_at`
      )
      .run(gameId, JSON.stringify(config), updatedAt);
  }

  /** Drop the coach and its transcript for a game. */
  deleteCoach(gameId: string): void {
    this.db.transaction(() => {
      this.db.prepare<[string]>('DELETE FROM coach_messages WHERE game_id = ?').run(gameId);
      this.db.prepare<[string]>('DELETE FROM game_coaches WHERE game_id = ?').run(gameId);
    })();
  }

  loadMessages(): StoredCoachMessage[] {
    const rows = this.db
      .prepare<[], MessageRow>(
        'SELECT id, game_id, role, text, ply, created_at FROM coach_messages ORDER BY created_at, rowid'
      )
      .all();
    const messages: StoredCoachMessage[] = [];
    for (const row of rows) {
      const message = toStoredMessage(row);
      if (message) messages.push(message);
    }
    return messages;
  }

  insertMessage(message: Readonly<StoredCoachMessage>): void {
    this.db
      .prepare<[string, string, string, string, number | null, number]>(
        `INSERT INTO coach_messages (id, game_id, role, text, ply, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(message.id, message.gameId, message.role, message.text, message.ply, message.createdAt);
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}
