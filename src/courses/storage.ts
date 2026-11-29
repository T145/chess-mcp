import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { CourseSnapshot } from '../shared/course.js';
import { parseCourseSnapshot } from './validate.js';

const SAFE_ID = /^[\w-]{1,64}$/u;

/**
 * One JSON file per course under `<dataDir>/courses`. Like {@link GameStorage},
 * every write is atomic and failures are logged instead of thrown so a
 * read-only disk cannot take the course server down.
 */
export class CourseStorage {
  readonly dataDir: string;
  private readonly coursesDir: string;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.coursesDir = path.join(this.dataDir, 'courses');
  }

  load(): CourseSnapshot[] {
    let entries: string[];
    try {
      entries = readdirSync(this.coursesDir);
    } catch {
      return [];
    }

    const snapshots: CourseSnapshot[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const file = path.join(this.coursesDir, entry);
      try {
        const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
        const snapshot = parseCourseSnapshot(parsed);
        if (snapshot) snapshots.push(snapshot);
        else console.warn(`Ignoring saved course with an invalid format: ${file}`);
      } catch (error) {
        console.warn(`Ignoring unreadable saved course ${file}:`, error);
      }
    }
    return snapshots;
  }

  save(snapshot: Readonly<CourseSnapshot>): void {
    try {
      mkdirSync(this.coursesDir, { recursive: true });
      const file = this.fileFor(snapshot.course.id);
      const temporary = `${file}.tmp`;
      writeFileSync(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
      renameSync(temporary, file);
    } catch (error) {
      console.error(`Failed to save course ${snapshot.course.id} to ${this.dataDir}:`, error);
    }
  }

  remove(id: string): void {
    try {
      rmSync(this.fileFor(id), { force: true });
    } catch (error) {
      console.error(`Failed to delete saved course ${id} from ${this.dataDir}:`, error);
    }
  }

  private fileFor(id: string): string {
    const safeId = SAFE_ID.test(id) ? id : encodeURIComponent(id);
    return path.join(this.coursesDir, `${safeId}.json`);
  }
}
