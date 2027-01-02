import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { Chess } from 'chess.js';
import { afterEach, describe, expect, it } from 'vitest';

import { AnalysisLibrary } from '../src/analysis/library.js';
import { DATABASE_FILE } from '../src/database.js';
import { UserError } from '../src/errors.js';
import { createApp } from '../src/server/app.js';
import {
  analysisFileName,
  analysisJson,
  analysisLineJson,
  analysisMovetext,
  analysisPgn,
  normalizeAnalysisMoves,
  STANDARD_START_FEN,
  UNCOLLECTED_FILTER,
  type AnalysisCollectionListResponse,
  type AnalysisCollectionResponse,
  type SavedAnalysis,
  type SavedAnalysisListResponse,
  type SavedAnalysisResponse
} from '../src/shared/analysisLibrary.js';
import { GameStore } from '../src/store.js';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E4_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const EPOCH = Date.UTC(2027, 0, 2);
const createdDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-analysis-'));
  createdDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('analysis library helpers', { tags: ['unit'] }, () => {
  it('replays UCI moves into canonical UCI and SAN', () => {
    const moves = normalizeAnalysisMoves(STANDARD_START_FEN, [
      { uci: 'e2e4' },
      { uci: 'e7e5' },
      { uci: 'g1f3' }
    ]);
    expect(moves).toEqual([
      { uci: 'e2e4', san: 'e4' },
      { uci: 'e7e5', san: 'e5' },
      { uci: 'g1f3', san: 'Nf3' }
    ]);
    expect(normalizeAnalysisMoves(STANDARD_START_FEN, [])).toEqual([]);
  });

  it('rejects malformed and illegal moves', () => {
    expect(() => normalizeAnalysisMoves(STANDARD_START_FEN, [{ uci: 'xyz' }])).toThrow(
      /Move 1 \("xyz"\) is not a UCI move/u
    );
    expect(() => normalizeAnalysisMoves(STANDARD_START_FEN, [{ uci: 'e2e5' }])).toThrow(
      /Move 1 \("e2e5"\) is not legal from this position/u
    );
    expect(() =>
      normalizeAnalysisMoves(STANDARD_START_FEN, [{ uci: 'e2e4' }, { uci: 'e2e4' }])
    ).toThrow(/Move 2/u);
    expect(() => normalizeAnalysisMoves('not a fen', [])).toThrow(/Invalid FEN/u);
  });

  it('writes movetext numbered from the starting position', () => {
    const moves = normalizeAnalysisMoves(STANDARD_START_FEN, [
      { uci: 'e2e4' },
      { uci: 'e7e5' },
      { uci: 'g1f3' }
    ]);
    expect(analysisMovetext({ startFen: STANDARD_START_FEN, moves })).toBe('1. e4 e5 2. Nf3 *');
    expect(analysisMovetext({ startFen: STANDARD_START_FEN, moves: [] })).toBe('*');

    const blackMoves = normalizeAnalysisMoves(AFTER_E4, [{ uci: 'e7e5' }, { uci: 'g1f3' }]);
    expect(analysisMovetext({ startFen: AFTER_E4, moves: blackMoves })).toBe('1... e5 2. Nf3 *');

    const whiteMoves = normalizeAnalysisMoves(AFTER_E4_E5, [{ uci: 'g1f3' }, { uci: 'b8c6' }]);
    expect(analysisMovetext({ startFen: AFTER_E4_E5, moves: whiteMoves })).toBe('2. Nf3 Nc6 *');
  });

  it('writes a complete PGN with SetUp and FEN only for a custom start', () => {
    const date = new Date(EPOCH);
    const standard = analysisPgn(
      {
        startFen: STANDARD_START_FEN,
        moves: normalizeAnalysisMoves(STANDARD_START_FEN, [{ uci: 'e2e4' }, { uci: 'e7e5' }])
      },
      date
    );
    expect(standard).toContain('[Event "Analysis"]');
    expect(standard).toContain('[Date "2027.01.02"]');
    expect(standard).toContain('[Result "*"]');
    expect(standard).not.toContain('[SetUp');
    expect(standard).not.toContain('[FEN');
    expect(standard.endsWith('\n\n1. e4 e5 *\n')).toBe(true);

    const custom = analysisPgn(
      {
        startFen: AFTER_E4_E5,
        moves: normalizeAnalysisMoves(AFTER_E4_E5, [{ uci: 'g1f3' }, { uci: 'b8c6' }])
      },
      date
    );
    expect(custom).toContain('[SetUp "1"]');
    expect(custom).toContain(`[FEN "${AFTER_E4_E5}"]`);
    expect(custom.endsWith('\n\n2. Nf3 Nc6 *\n')).toBe(true);

    // chess.js reads the document back from the custom starting position.
    const board = new Chess();
    board.loadPgn(custom, { strict: false });
    expect(board.history()).toEqual(['Nf3', 'Nc6']);
    expect(board.fen()).toBe('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
  });

  it('serialises saved analyses and lines as pretty JSON', () => {
    const analysis: SavedAnalysis = {
      id: 'abc12345',
      name: 'Opening prep',
      startFen: STANDARD_START_FEN,
      moves: [{ uci: 'e2e4', san: 'e4' }],
      collectionId: null,
      createdAt: EPOCH,
      updatedAt: EPOCH
    };
    expect(JSON.parse(analysisJson(analysis))).toEqual(analysis);
    expect(analysisJson(analysis)).toContain('\n  "name": "Opening prep"');
    expect(
      JSON.parse(analysisLineJson({ startFen: analysis.startFen, moves: analysis.moves }))
    ).toEqual({ startFen: analysis.startFen, moves: analysis.moves });
  });

  it('derives safe download filenames', () => {
    expect(analysisFileName('Opening Prep: Sicilian!', 'pgn')).toBe('opening-prep-sicilian.pgn');
    expect(analysisFileName('   ', 'json')).toBe('analysis.json');
    expect(analysisFileName('a/b\\c', 'pgn')).toBe('a-b-c.pgn');
  });
});

describe('AnalysisLibrary', () => {
  it('creates, lists, reads, renames, and deletes analyses in memory', () => {
    let now = EPOCH;
    const library = new AnalysisLibrary({ now: () => now });
    const created = library.create({
      startFen: STANDARD_START_FEN,
      moves: [{ uci: 'e2e4' }, { uci: 'e7e5' }]
    });

    expect(created.id).toMatch(/^[a-f0-9]{8}$/u);
    expect(created.name).toBe('Analysis 2027-01-02');
    expect(created.startFen).toBe(STANDARD_START_FEN);
    expect(created.moves).toEqual([
      { uci: 'e2e4', san: 'e4' },
      { uci: 'e7e5', san: 'e5' }
    ]);
    expect(created.createdAt).toBe(EPOCH);
    expect(created.updatedAt).toBe(EPOCH);

    now += 1_000;
    const second = library.create({
      name: '  Endgame  ',
      startFen: AFTER_E4,
      moves: [{ uci: 'e7e5' }]
    });
    expect(second.name).toBe('Endgame');
    expect(second.startFen).toBe(AFTER_E4);

    expect(library.list().map((analysis) => analysis.id)).toEqual([second.id, created.id]);
    expect(library.get(created.id)).toEqual(created);

    now += 1_000;
    const renamed = library.update(created.id, { name: 'Opening prep' });
    expect(renamed.name).toBe('Opening prep');
    expect(renamed.updatedAt).toBe(EPOCH + 2_000);
    expect(library.list().map((analysis) => analysis.id)).toEqual([created.id, second.id]);

    // A no-op update does not bump the timestamp.
    expect(library.update(created.id, {}).updatedAt).toBe(EPOCH + 2_000);
    expect(library.update(created.id, { name: 'Opening prep' }).updatedAt).toBe(EPOCH + 2_000);

    library.delete(second.id);
    expect(library.list().map((analysis) => analysis.id)).toEqual([created.id]);
  });

  it('reports missing analyses as UserErrors', () => {
    const library = new AnalysisLibrary();
    expect(() => library.get('missing')).toThrow(UserError);
    expect(() => library.get('missing')).toThrow(/Saved analysis not found: missing\./u);
    expect(() => library.update('missing', { name: 'X' })).toThrow(UserError);
    expect(() => {
      library.delete('missing');
    }).toThrow(UserError);
  });

  it('validates the FEN, moves, and name', () => {
    const library = new AnalysisLibrary();
    expect(() => library.create({ startFen: 'nope', moves: [] })).toThrow(/not a valid FEN/u);
    expect(() =>
      library.create({ startFen: STANDARD_START_FEN, moves: [{ uci: 'e2e5' }] })
    ).toThrow(/not legal from this position/u);
    expect(() =>
      library.create({ name: 'x'.repeat(81), startFen: STANDARD_START_FEN, moves: [] })
    ).toThrow(/1-80 characters/u);
    expect(() => library.create({ name: '   ', startFen: STANDARD_START_FEN, moves: [] })).toThrow(
      /1-80 characters/u
    );
    expect(() =>
      library.create({
        startFen: STANDARD_START_FEN,
        moves: Array.from({ length: 501 }, () => ({ uci: 'e2e4' }))
      })
    ).toThrow(/at most 500 moves/u);

    const saved = library.create({ startFen: STANDARD_START_FEN, moves: [] });
    expect(() => library.update(saved.id, { name: '  ' })).toThrow(/1-80 characters/u);
  });

  it('persists analyses in SQLite across reopens', () => {
    const dataDir = tempDir();
    const library = new AnalysisLibrary({ dataDir, now: () => EPOCH });
    const first = library.create({
      name: 'Sicilian',
      startFen: AFTER_E4,
      moves: [{ uci: 'e7e5' }, { uci: 'g1f3' }]
    });
    const second = library.create({ name: 'Scratch', startFen: STANDARD_START_FEN, moves: [] });
    library.update(first.id, { name: 'Sicilian Najdorf' });
    library.delete(second.id);
    library.close();

    const reopened = new AnalysisLibrary({ dataDir });
    try {
      const list = reopened.list();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        id: first.id,
        name: 'Sicilian Najdorf',
        startFen: AFTER_E4,
        moves: [
          { uci: 'e7e5', san: 'e5' },
          { uci: 'g1f3', san: 'Nf3' }
        ],
        createdAt: EPOCH
      });
      expect(reopened.get(first.id).name).toBe('Sicilian Najdorf');
      reopened.delete(first.id);
    } finally {
      reopened.close();
    }

    const empty = new AnalysisLibrary({ dataDir });
    try {
      expect(empty.list()).toEqual([]);
    } finally {
      empty.close();
    }
  });

  it('creates, renames, lists, and deletes collections while keeping analyses', () => {
    let now = EPOCH;
    const library = new AnalysisLibrary({ now: () => now });
    now += 1_000;
    const openings = library.createCollection('  Openings  ');
    const endgames = library.createCollection('Endgames');
    expect(openings).toMatchObject({
      name: 'Openings',
      analysisCount: 0,
      createdAt: EPOCH + 1_000
    });
    expect(endgames).toMatchObject({ name: 'Endgames', analysisCount: 0 });

    expect(library.listCollections().map((collection) => collection.name)).toEqual([
      'Endgames',
      'Openings'
    ]);

    const first = library.create({
      name: 'Ruy Lopez',
      startFen: STANDARD_START_FEN,
      moves: [{ uci: 'e2e4' }],
      collectionId: openings.id
    });
    now += 1_000;
    const second = library.create({
      name: 'Rook endgame',
      startFen: STANDARD_START_FEN,
      moves: [],
      collectionId: openings.id
    });
    const loose = library.create({ name: 'Loose line', startFen: STANDARD_START_FEN, moves: [] });
    expect(first.collectionId).toBe(openings.id);
    expect(loose.collectionId).toBeNull();
    expect(library.list(openings.id).map((analysis) => analysis.id)).toEqual([second.id, first.id]);
    expect(library.list(UNCOLLECTED_FILTER).map((analysis) => analysis.id)).toEqual([loose.id]);
    expect(library.list(endgames.id)).toEqual([]);
    expect(library.list()).toHaveLength(3);

    expect(
      library.listCollections().find((collection) => collection.id === openings.id)
    ).toMatchObject({ analysisCount: 2 });

    now += 1_000;
    const renamed = library.renameCollection(endgames.id, 'Endgame technique');
    expect(renamed.name).toBe('Endgame technique');
    expect(renamed.updatedAt).toBe(EPOCH + 3_000);
    expect(renamed.analysisCount).toBe(0);

    // Moving an analysis between collections and clearing it.
    const moved = library.update(loose.id, { collectionId: endgames.id, name: 'Moved line' });
    expect(moved).toMatchObject({ name: 'Moved line', collectionId: endgames.id });
    expect(library.update(loose.id, { collectionId: null }).collectionId).toBeNull();
    expect(() => library.update(loose.id, { collectionId: 'missing' })).toThrow(
      /Collection not found/u
    );

    // Deleting a collection keeps its analyses and makes them uncollected.
    library.update(loose.id, { collectionId: endgames.id });
    library.deleteCollection(endgames.id);
    expect(library.listCollections().map((collection) => collection.id)).toEqual([openings.id]);
    expect(library.get(loose.id).collectionId).toBeNull();
    expect(
      library
        .list()
        .map((analysis) => analysis.id)
        .toSorted()
    ).toEqual([first.id, second.id, loose.id].toSorted());
  });

  it('validates collection names and reports missing collections', () => {
    const library = new AnalysisLibrary();
    const openings = library.createCollection('Openings');
    expect(() => library.createCollection('   ')).toThrow(/1-60 characters/u);
    expect(() => library.createCollection('x'.repeat(61))).toThrow(/1-60 characters/u);
    expect(() => library.createCollection('openings')).toThrow(
      /A collection named "openings" already exists/u
    );

    const other = library.createCollection('Endgames');
    expect(() => library.renameCollection(other.id, 'OPENINGS')).toThrow(/already exists/u);
    // Renaming a collection to its own name (different case allowed) is fine.
    expect(library.renameCollection(other.id, 'Endgames').name).toBe('Endgames');
    expect(() => library.renameCollection('missing', 'X')).toThrow(
      /Collection not found: missing\./u
    );
    expect(() => {
      library.deleteCollection('missing');
    }).toThrow(UserError);

    expect(openings.id).toMatch(/^[a-f0-9]{8}$/u);
    expect(() =>
      library.create({
        name: 'Bad link',
        startFen: STANDARD_START_FEN,
        moves: [],
        collectionId: 'missing'
      })
    ).toThrow(/Collection not found: missing\./u);
  });

  it('persists collections and assignments across reopens', () => {
    const dataDir = tempDir();
    const library = new AnalysisLibrary({ dataDir, now: () => EPOCH });
    const openings = library.createCollection('Openings');
    const tactics = library.createCollection('Tactics');
    const analysis = library.create({
      name: 'Saved line',
      startFen: STANDARD_START_FEN,
      moves: [{ uci: 'e2e4' }, { uci: 'e7e5' }],
      collectionId: openings.id
    });
    library.renameCollection(tactics.id, 'Tactics and mates');
    library.deleteCollection(tactics.id);
    library.close();

    const reopened = new AnalysisLibrary({ dataDir });
    try {
      expect(reopened.listCollections()).toEqual([
        expect.objectContaining({ id: openings.id, name: 'Openings', analysisCount: 1 })
      ]);
      expect(reopened.get(analysis.id)).toMatchObject({
        name: 'Saved line',
        collectionId: openings.id
      });
      // Deleting the collection after a reopen clears the assignment for good.
      reopened.deleteCollection(openings.id);
    } finally {
      reopened.close();
    }

    const afterDelete = new AnalysisLibrary({ dataDir });
    try {
      expect(afterDelete.listCollections()).toEqual([]);
      expect(afterDelete.get(analysis.id).collectionId).toBeNull();
      expect(afterDelete.list(UNCOLLECTED_FILTER)).toHaveLength(1);
    } finally {
      afterDelete.close();
    }
  });

  it('upgrades a schema-10 database with the collections column', () => {
    const dataDir = tempDir();
    const raw = new Database(path.join(dataDir, DATABASE_FILE));
    raw.exec(`CREATE TABLE saved_analyses (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      start_fen TEXT NOT NULL,
      moves TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`);
    raw.prepare('PRAGMA user_version = 10').run();
    raw
      .prepare(
        'INSERT INTO saved_analyses (id, name, start_fen, moves, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run('legacy01', 'Legacy line', STANDARD_START_FEN, '[]', EPOCH, EPOCH);
    raw.close();

    const library = new AnalysisLibrary({ dataDir });
    try {
      expect(library.get('legacy01')).toMatchObject({
        name: 'Legacy line',
        collectionId: null
      });
      const collection = library.createCollection('Imported');
      const moved = library.update('legacy01', { collectionId: collection.id });
      expect(moved.collectionId).toBe(collection.id);
      expect(library.list(collection.id)).toHaveLength(1);
    } finally {
      library.close();
    }
  });
});

async function serveAnalyses(
  analyses: Readonly<AnalysisLibrary>
): Promise<{ base: string; close: () => Promise<void> }> {
  const store = new GameStore({ autoTick: false });
  const { app, mcpHandler } = createApp(store, { analyses });
  const server = createServer((req, res) => {
    app(req, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  };
}

async function getJson<T>(url: string): Promise<{ status: number; body: T }> {
  const response = await fetch(url);
  return { status: response.status, body: (await response.json()) as T };
}

describe('analysis library routes', { tags: ['integration'] }, () => {
  it('saves, lists, reads, renames, exports, and deletes an analysis', async () => {
    const storage = new AnalysisLibrary({ now: () => EPOCH });
    const server = await serveAnalyses(storage);
    try {
      const created = await fetch(`${server.base}/api/analyses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Opening prep',
          startFen: STANDARD_START_FEN,
          moves: [{ uci: 'e2e4' }, { uci: 'e7e5' }]
        })
      });
      expect(created.status).toBe(201);
      const createdBody = (await created.json()) as SavedAnalysisResponse;
      const analysis = createdBody.analysis;
      expect(analysis.name).toBe('Opening prep');
      expect(analysis.moves).toEqual([
        { uci: 'e2e4', san: 'e4' },
        { uci: 'e7e5', san: 'e5' }
      ]);

      const list = await getJson<SavedAnalysisListResponse>(`${server.base}/api/analyses`);
      expect(list.status).toBe(200);
      expect(list.body.analyses).toEqual([analysis]);

      const read = await getJson<SavedAnalysisResponse>(
        `${server.base}/api/analyses/${analysis.id}`
      );
      expect(read.body.analysis).toEqual(analysis);

      const patched = await fetch(`${server.base}/api/analyses/${analysis.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Renamed line' })
      });
      expect(patched.status).toBe(200);
      expect(((await patched.json()) as SavedAnalysisResponse).analysis.name).toBe('Renamed line');

      const pgn = await fetch(`${server.base}/api/analyses/${analysis.id}/export`);
      expect(pgn.status).toBe(200);
      expect(pgn.headers.get('content-type')).toContain('application/x-chess-pgn');
      expect(pgn.headers.get('content-disposition')).toBe(
        'attachment; filename="renamed-line.pgn"'
      );
      const pgnText = await pgn.text();
      expect(pgnText).toContain('[Event "Analysis"]');
      expect(pgnText).toContain('[Date "2027.01.02"]');
      expect(pgnText).toContain('1. e4 e5 *');

      const json = await fetch(`${server.base}/api/analyses/${analysis.id}/export?format=json`);
      expect(json.status).toBe(200);
      expect(json.headers.get('content-type')).toContain('application/json');
      expect(json.headers.get('content-disposition')).toBe(
        'attachment; filename="renamed-line.json"'
      );
      const jsonBody = JSON.parse(await json.text()) as SavedAnalysis;
      expect(jsonBody).toMatchObject({
        id: analysis.id,
        name: 'Renamed line',
        startFen: STANDARD_START_FEN
      });

      const removed = await fetch(`${server.base}/api/analyses/${analysis.id}`, {
        method: 'DELETE'
      });
      expect(removed.status).toBe(200);
      const gone = await getJson<{ error: string }>(`${server.base}/api/analyses/${analysis.id}`);
      expect(gone.status).toBe(400);
      expect(gone.body.error).toMatch(/Saved analysis not found/u);
    } finally {
      await server.close();
      storage.close();
    }
  });

  it('rejects invalid saves and unknown export formats', async () => {
    const storage = new AnalysisLibrary({ now: () => EPOCH });
    const server = await serveAnalyses(storage);
    try {
      const badMove = await fetch(`${server.base}/api/analyses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startFen: STANDARD_START_FEN,
          moves: [{ uci: 'e2e5' }]
        })
      });
      expect(badMove.status).toBe(400);
      expect(((await badMove.json()) as { error: string }).error).toMatch(
        /not legal from this position/u
      );

      const malformed = await fetch(`${server.base}/api/analyses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startFen: STANDARD_START_FEN,
          moves: [{ uci: 'not-a-move' }]
        })
      });
      expect(malformed.status).toBe(400);

      const created = await fetch(`${server.base}/api/analyses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Line', startFen: STANDARD_START_FEN, moves: [] })
      });
      const { analysis } = (await created.json()) as SavedAnalysisResponse;

      const badFormat = await getJson<{ error: string }>(
        `${server.base}/api/analyses/${analysis.id}/export?format=xml`
      );
      expect(badFormat.status).toBe(400);
      expect(badFormat.body.error).toMatch(/Unknown export format "xml"/u);
    } finally {
      await server.close();
      storage.close();
    }
  });
});

describe('analysis collection routes', { tags: ['integration'] }, () => {
  it('creates, lists, renames, assigns, and deletes collections', async () => {
    const storage = new AnalysisLibrary({ now: () => EPOCH });
    const server = await serveAnalyses(storage);
    try {
      const createdCollection = await fetch(`${server.base}/api/analysis-collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Openings' })
      });
      expect(createdCollection.status).toBe(201);
      const { collection } = (await createdCollection.json()) as AnalysisCollectionResponse;
      expect(collection).toMatchObject({ name: 'Openings', analysisCount: 0 });

      const createdAnalysis = await fetch(`${server.base}/api/analyses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Ruy Lopez',
          startFen: STANDARD_START_FEN,
          moves: [{ uci: 'e2e4' }],
          collectionId: collection.id
        })
      });
      expect(createdAnalysis.status).toBe(201);
      const { analysis } = (await createdAnalysis.json()) as SavedAnalysisResponse;
      expect(analysis.collectionId).toBe(collection.id);

      const loose = await fetch(`${server.base}/api/analyses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Loose line', startFen: STANDARD_START_FEN, moves: [] })
      });
      const { analysis: looseAnalysis } = (await loose.json()) as SavedAnalysisResponse;
      expect(looseAnalysis.collectionId).toBeNull();

      const collections = await getJson<AnalysisCollectionListResponse>(
        `${server.base}/api/analysis-collections`
      );
      expect(collections.body.collections).toEqual([
        expect.objectContaining({ id: collection.id, name: 'Openings', analysisCount: 1 })
      ]);

      const renamedCollection = await fetch(
        `${server.base}/api/analysis-collections/${collection.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'White openings' })
        }
      );
      expect(renamedCollection.status).toBe(200);
      expect(((await renamedCollection.json()) as AnalysisCollectionResponse).collection.name).toBe(
        'White openings'
      );

      const assigned = await fetch(`${server.base}/api/analyses/${looseAnalysis.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collectionId: collection.id })
      });
      expect(assigned.status).toBe(200);
      expect(((await assigned.json()) as SavedAnalysisResponse).analysis.collectionId).toBe(
        collection.id
      );

      const filtered = await getJson<SavedAnalysisListResponse>(
        `${server.base}/api/analyses?collectionId=${collection.id}`
      );
      expect(filtered.body.analyses.map((entry) => entry.id).toSorted()).toEqual(
        [analysis.id, looseAnalysis.id].toSorted()
      );
      const uncollected = await getJson<SavedAnalysisListResponse>(
        `${server.base}/api/analyses?collectionId=uncollected`
      );
      expect(uncollected.body.analyses).toEqual([]);

      const cleared = await fetch(`${server.base}/api/analyses/${looseAnalysis.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collectionId: null })
      });
      expect(((await cleared.json()) as SavedAnalysisResponse).analysis.collectionId).toBeNull();

      const removed = await fetch(`${server.base}/api/analysis-collections/${collection.id}`, {
        method: 'DELETE'
      });
      expect(removed.status).toBe(200);
      const afterDelete = await getJson<SavedAnalysisResponse>(
        `${server.base}/api/analyses/${analysis.id}`
      );
      expect(afterDelete.body.analysis.collectionId).toBeNull();
      const remaining = await getJson<AnalysisCollectionListResponse>(
        `${server.base}/api/analysis-collections`
      );
      expect(remaining.body.collections).toEqual([]);
    } finally {
      await server.close();
      storage.close();
    }
  });

  it('rejects duplicate collection names and unknown collection ids', async () => {
    const storage = new AnalysisLibrary({ now: () => EPOCH });
    const server = await serveAnalyses(storage);
    try {
      const first = await fetch(`${server.base}/api/analysis-collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Endgames' })
      });
      expect(first.status).toBe(201);
      const duplicatePost = await fetch(`${server.base}/api/analysis-collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'endgames' })
      });
      expect(duplicatePost.status).toBe(400);
      expect(((await duplicatePost.json()) as { error: string }).error).toMatch(/already exists/u);

      const created = await fetch(`${server.base}/api/analyses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Line', startFen: STANDARD_START_FEN, moves: [] })
      });
      const { analysis } = (await created.json()) as SavedAnalysisResponse;
      const badAssign = await fetch(`${server.base}/api/analyses/${analysis.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collectionId: 'missing' })
      });
      expect(badAssign.status).toBe(400);
      expect(((await badAssign.json()) as { error: string }).error).toMatch(
        /Collection not found/u
      );

      const badCreate = await fetch(`${server.base}/api/analyses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Bad',
          startFen: STANDARD_START_FEN,
          moves: [],
          collectionId: 'missing'
        })
      });
      expect(badCreate.status).toBe(400);

      const missingRename = await fetch(`${server.base}/api/analysis-collections/missing`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Nope' })
      });
      expect(missingRename.status).toBe(400);
      const missingDelete = await fetch(`${server.base}/api/analysis-collections/missing`, {
        method: 'DELETE'
      });
      expect(missingDelete.status).toBe(400);
    } finally {
      await server.close();
      storage.close();
    }
  });
});
