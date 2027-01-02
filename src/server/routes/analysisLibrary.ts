import type { Express } from 'express';

import { UserError } from '../../errors.js';
import {
  analysisFileName,
  analysisJson,
  analysisPgn,
  type SavedAnalysisListResponse,
  type SavedAnalysisResponse
} from '../../shared/analysisLibrary.js';
import { createAnalysisSchema, parseBody, updateAnalysisSchema } from '../schemas.js';
import type { ServerContext } from '../types.js';

/** Saved analyses: list, save, read, rename, delete, and PGN/JSON export. */
export function registerAnalysisLibraryRoutes(app: Express, ctx: Readonly<ServerContext>): void {
  const { analyses } = ctx;

  app.get('/api/analyses', (_req, res) => {
    const body: SavedAnalysisListResponse = { analyses: analyses.list() };
    res.json(body);
  });

  app.post('/api/analyses', (req, res) => {
    const input = parseBody(createAnalysisSchema, req.body);
    const body: SavedAnalysisResponse = { analysis: analyses.create(input) };
    res.status(201).json(body);
  });

  app.get('/api/analyses/:id/export', (req, res) => {
    const analysis = analyses.get(req.params.id);
    const rawQuery =
      typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : '';
    const format = rawQuery.length === 0 ? 'pgn' : rawQuery;
    if (format !== 'pgn' && format !== 'json') {
      throw new UserError(`Unknown export format "${format}". Use pgn or json.`);
    }
    const text =
      format === 'pgn'
        ? analysisPgn(analysis, new Date(analysis.updatedAt))
        : analysisJson(analysis);
    res.setHeader(
      'Content-Type',
      format === 'pgn'
        ? 'application/x-chess-pgn; charset=utf-8'
        : 'application/json; charset=utf-8'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${analysisFileName(analysis.name, format)}"`
    );
    res.send(text);
  });

  app.get('/api/analyses/:id', (req, res) => {
    const body: SavedAnalysisResponse = { analysis: analyses.get(req.params.id) };
    res.json(body);
  });

  app.patch('/api/analyses/:id', (req, res) => {
    const input = parseBody(updateAnalysisSchema, req.body);
    const body: SavedAnalysisResponse = { analysis: analyses.update(req.params.id, input) };
    res.json(body);
  });

  app.delete('/api/analyses/:id', (req, res) => {
    analyses.delete(req.params.id);
    res.json({ ok: true });
  });
}
