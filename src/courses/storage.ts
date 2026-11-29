import path from 'node:path';

import { openDatabase, type SqliteDatabase } from '../database.js';
import type { CourseSnapshot } from '../shared/course.js';
import { parseCourseSnapshot } from './validate.js';

/**
 * SQLite repository for authored courses. The validated course snapshot is
 * stored as JSON so the course aggregate keeps its existing shape.
 */
export class CourseStorage {
  readonly dataDir: string;
  readonly db: SqliteDatabase;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.db = openDatabase(this.dataDir);
  }

  load(): CourseSnapshot[] {
    const rows = this.db
      .prepare<[], { id: string; snapshot: string }>(
        'SELECT id, snapshot FROM courses ORDER BY updated_at ASC'
      )
      .all();

    const snapshots: CourseSnapshot[] = [];
    for (const row of rows) {
      try {
        const snapshot = parseCourseSnapshot(JSON.parse(row.snapshot));
        if (snapshot) snapshots.push(snapshot);
        else console.warn(`Ignoring saved course with an invalid format: ${row.id}`);
      } catch (error) {
        console.warn(`Ignoring unreadable saved course ${row.id}:`, error);
      }
    }
    return snapshots;
  }

  save(snapshot: Readonly<CourseSnapshot>): void {
    this.db
      .prepare<[string, string, string, number, number]>(
        `INSERT INTO courses (id, snapshot, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           snapshot = excluded.snapshot,
           status = excluded.status,
           updated_at = excluded.updated_at`
      )
      .run(
        snapshot.course.id,
        JSON.stringify(snapshot),
        snapshot.course.status,
        snapshot.course.createdAt,
        snapshot.course.updatedAt
      );
  }

  remove(id: string): void {
    this.db.prepare<[string]>('DELETE FROM courses WHERE id = ?').run(id);
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}
