import { UserError } from '../../errors.js';
import type { OpeningLine } from '../../shared/openings.js';
import type { OpeningCatalogSource } from './context.js';

/** Resolve the loaded opening catalog or fail with a tool-friendly message. */
export function requireCatalog(openings: OpeningCatalogSource | null): OpeningLine[] {
  const catalog = openings?.catalog() ?? null;
  if (!catalog || catalog.length === 0) {
    throw new UserError(
      'The opening catalog is not ready yet. Wait for the server to finish downloading the ' +
        'opening dataset, then try again.'
    );
  }
  return catalog;
}
