import { createInterface } from 'node:readline';

import {
  parseLichessCsvLine,
  toStoredPuzzle,
  type LichessPuzzleRow,
  type StoredPuzzle
} from './core.js';
import { createZstdCsvStream } from './zstd.js';

export interface PuzzleImportProgress {
  /** Rows kept for import so far. */
  readonly rows: number;
  /** CSV lines read so far (including skipped rows). */
  readonly seen: number;
}

/** Minimal storage surface the importer needs (easy to fake in tests). */
export interface PuzzleSink {
  insertMany(puzzles: readonly StoredPuzzle[]): void;
}

export interface PuzzleImportOptions {
  readonly file: string;
  readonly storage: PuzzleSink;
  readonly log?: (message: string) => void;
  readonly onProgress?: (progress: Readonly<PuzzleImportProgress>) => void;
  /** Cap per primary theme so one popular tag cannot crowd out the rest. */
  readonly perTheme?: number;
  /** Overall cap; keeps the SQLite index small (tens of thousands, not millions). */
  readonly maxRows?: number;
}

const INSERT_BATCH = 500;

/**
 * Stream the compressed Lichess CSV through zstd and keep a stratified sample:
 * up to `perTheme` puzzles for each primary theme, capped at `maxRows`. The
 * whole export is scanned (the file is ordered by puzzle id, which is effectively
 * random) but only the sample is normalized with chess.js and written to SQLite.
 */
export async function importLichessPuzzles(
  options: Readonly<PuzzleImportOptions>
): Promise<number> {
  const perTheme = options.perTheme ?? 400;
  const maxRows = options.maxRows ?? 30_000;

  const input = createZstdCsvStream(options.file);
  const reader = createInterface({ input, crlfDelay: Infinity });

  const raw: LichessPuzzleRow[] = [];
  const themeCounts = new Map<string, number>();
  let seen = 0;

  try {
    for await (const line of reader) {
      seen += 1;
      const row = parseLichessCsvLine(line);
      if (!row) continue;

      const theme = row.themes.split(' ')[0] ?? 'mix';
      const used = themeCounts.get(theme) ?? 0;
      if (used >= perTheme) continue;

      themeCounts.set(theme, used + 1);
      raw.push(row);
      if (raw.length >= maxRows) break;
      if (seen % 100_000 === 0) options.onProgress?.({ rows: raw.length, seen });
    }
  } finally {
    reader.close();
    input.destroy();
  }

  const puzzles: StoredPuzzle[] = [];
  for (const row of raw) {
    const puzzle = toStoredPuzzle(row);
    if (puzzle) puzzles.push(puzzle);
  }

  if (puzzles.length === 0) {
    throw new Error('The puzzle file contained no usable rows.');
  }

  for (let index = 0; index < puzzles.length; index += INSERT_BATCH) {
    options.storage.insertMany(puzzles.slice(index, index + INSERT_BATCH));
  }

  options.log?.(`Puzzles: kept ${puzzles.length} of ${seen} rows (${themeCounts.size} themes)`);
  options.onProgress?.({ rows: puzzles.length, seen });
  return puzzles.length;
}
