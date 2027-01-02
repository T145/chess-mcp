/**
 * Saved analysis lines and their exported forms. The analysis board saves a
 * starting FEN plus a UCI/SAN move list; the same line serialises to PGN and
 * JSON for download.
 */
import { Chess, DEFAULT_POSITION } from 'chess.js';

import { normalizeFen } from './openings.js';

export const STANDARD_START_FEN = DEFAULT_POSITION;
export const MAX_ANALYSIS_MOVES = 500;
export const MAX_ANALYSIS_NAME = 80;
export const MAX_COLLECTION_NAME = 60;
/** Collection filter value for saved analyses that belong to no collection. */
export const UNCOLLECTED_FILTER = 'uncollected';

/** A library collection that groups saved analyses. */
export interface AnalysisCollection {
  readonly id: string;
  readonly name: string;
  /** Number of saved analyses currently filed in this collection. */
  readonly analysisCount: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Name payload for creating or renaming a collection. */
export interface CollectionRequest {
  readonly name: string;
}

/** One move in a saved line: canonical UCI and SAN. */
export interface SavedAnalysisMove {
  readonly uci: string;
  readonly san: string;
}

/** A UCI move as submitted to the save endpoint. */
export interface SavedAnalysisMoveInput {
  readonly uci: string;
}

/** A saved analysis line. */
export interface SavedAnalysis {
  readonly id: string;
  readonly name: string;
  readonly startFen: string;
  readonly moves: readonly SavedAnalysisMove[];
  /** Collection this analysis belongs to, or null when uncollected. */
  readonly collectionId: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** The starting position and move list of an analysis line. */
export interface AnalysisLine {
  readonly startFen: string;
  readonly moves: readonly SavedAnalysisMove[];
}

export interface CreateAnalysisRequest {
  readonly name?: string;
  readonly startFen: string;
  readonly moves: readonly SavedAnalysisMoveInput[];
  readonly collectionId?: string | null;
}

export interface UpdateAnalysisRequest {
  readonly name?: string;
  /** Move the analysis into this collection, or null to unfile it. */
  readonly collectionId?: string | null;
}

export interface SavedAnalysisResponse {
  readonly analysis: SavedAnalysis;
}

export interface SavedAnalysisListResponse {
  readonly analyses: readonly SavedAnalysis[];
}

export interface AnalysisCollectionResponse {
  readonly collection: AnalysisCollection;
}

export interface AnalysisCollectionListResponse {
  readonly collections: readonly AnalysisCollection[];
}

const UCI_MOVE = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/u;

function isPromotion(value: string | undefined): value is 'q' | 'r' | 'b' | 'n' {
  return value === 'q' || value === 'r' || value === 'b' || value === 'n';
}

/**
 * Replay UCI moves from `startFen`, returning canonical UCI and SAN moves.
 * Throws an Error naming the offending move when one is malformed or illegal.
 */
export function normalizeAnalysisMoves(
  startFen: string,
  moves: readonly SavedAnalysisMoveInput[]
): SavedAnalysisMove[] {
  const chess = new Chess(startFen.trim());
  return moves.map((move, index) => {
    const text = move.uci.trim().toLowerCase();
    const match = UCI_MOVE.exec(text);
    const from = match?.[1];
    const to = match?.[2];
    if (!from || !to) {
      throw new Error(`Move ${index + 1} ("${move.uci}") is not a UCI move.`);
    }
    const promotion = match[3];
    let played;
    try {
      played = chess.move({
        from,
        to,
        ...(isPromotion(promotion) ? { promotion } : {})
      });
    } catch {
      throw new Error(`Move ${index + 1} ("${move.uci}") is not legal from this position.`);
    }
    return { uci: `${from}${to}${isPromotion(promotion) ? promotion : ''}`, san: played.san };
  });
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

/** PGN movetext for a line, numbered from the starting position, ending with `*`. */
export function analysisMovetext(line: Readonly<AnalysisLine>): string {
  const startFen = line.startFen.trim();
  const fields = startFen.split(/\s+/u);
  const parsedFullmove = Math.trunc(Number(fields[5] ?? '1'));
  let fullmove = Number.isFinite(parsedFullmove) && parsedFullmove > 0 ? parsedFullmove : 1;
  let whiteToMove = fields[1] !== 'b';
  const parts: string[] = [];
  for (const move of line.moves) {
    if (whiteToMove) {
      parts.push(`${fullmove}.`, move.san);
    } else {
      if (parts.length === 0) parts.push(`${fullmove}...`);
      parts.push(move.san);
      fullmove += 1;
    }
    whiteToMove = !whiteToMove;
  }
  parts.push('*');
  return parts.join(' ');
}

/**
 * A complete PGN document for a line. A non-standard start adds the SetUp and
 * FEN headers chess.js and other readers need to replay it correctly.
 */
export function analysisPgn(
  line: Readonly<AnalysisLine>,
  date: Readonly<Date> = new Date()
): string {
  const startFen = line.startFen.trim();
  const headers = [
    '[Event "Analysis"]',
    '[Site "chess-mcp"]',
    `[Date "${date.getUTCFullYear()}.${twoDigits(date.getUTCMonth() + 1)}.${twoDigits(date.getUTCDate())}"]`,
    '[Round "-"]',
    '[White "Analysis"]',
    '[Black "Analysis"]',
    '[Result "*"]'
  ];
  if (normalizeFen(startFen) !== normalizeFen(STANDARD_START_FEN)) {
    headers.push('[SetUp "1"]', `[FEN "${startFen}"]`);
  }
  return `${headers.join('\n')}\n\n${analysisMovetext(line)}\n`;
}

/** Pretty-printed JSON for a saved analysis, including its metadata. */
export function analysisJson(analysis: Readonly<SavedAnalysis>): string {
  return JSON.stringify(analysis, null, 2);
}

/** Pretty-printed JSON for an unsaved line. */
export function analysisLineJson(line: Readonly<AnalysisLine>): string {
  return JSON.stringify(line, null, 2);
}

/** A safe download filename derived from the analysis name. */
export function analysisFileName(name: string, extension: 'pgn' | 'json'): string {
  const base = name
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '')
    .slice(0, 60);
  return `${base.length > 0 ? base : 'analysis'}.${extension}`;
}
