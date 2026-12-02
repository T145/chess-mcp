import type { OpeningLine } from '../../shared/openings.js';
import type { PositionEngine } from '../analysis.js';
import type { CourseRoutes } from '../store.js';

/** The sub-set of OpeningService the course server needs (easy to fake in tests). */
export interface OpeningCatalogSource {
  catalog(): OpeningLine[] | null;
}

/** Collaborators shared by the course-authoring tool registrars. */
export interface CourseMcpContext {
  readonly courses: CourseRoutes;
  readonly openings: OpeningCatalogSource | null;
  readonly engine: PositionEngine | null;
}
