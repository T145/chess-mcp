export type PieceColor = 'white' | 'black';
export type PieceKind = 'k' | 'q' | 'r' | 'b' | 'n' | 'p';

export const PIECE_CODES = [
  'wK',
  'wQ',
  'wR',
  'wB',
  'wN',
  'wP',
  'bK',
  'bQ',
  'bR',
  'bB',
  'bN',
  'bP'
] as const;

export type PieceCode = (typeof PIECE_CODES)[number];

/**
 * How a host names its twelve piece files, written by example: Lichess serves
 * `wK.svg`, ShareChess `kw.svg`, PyChess `wk.svg`, and ansuz `WhiteKing.svg`.
 */
export type PieceFileNaming = 'wK' | 'wk' | 'kw' | 'WhiteKing';

/** Who made a set, under which licence, and where that licence is stated. */
export interface PieceThemeCredit {
  readonly author: string;
  readonly license: string;
  readonly licenseUrl: string;
}

interface PieceThemeMetadata {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly source: string;
  readonly sourceUrl: string;
  /** The set this one recolours, when it is a colour variant of another theme. */
  readonly variantOf?: string;
}

/** A resolved theme as sent to the web app. */
export interface PieceThemeCatalogEntry extends PieceThemeMetadata {
  readonly kind: 'open' | 'local';
  readonly baseUrl: string;
  readonly extension: 'svg' | 'png';
}

type PieceThemeAssetSource =
  /** A folder of twelve files under a fixed naming convention. */
  | { readonly type: 'folder'; readonly url: string; readonly naming: PieceFileNaming }
  | { readonly type: 'chesscom'; readonly slug: string }
  | { readonly type: 'chesscomAssets'; readonly slug: string }
  | { readonly type: 'chesscomTheme'; readonly slug: string }
  | { readonly type: 'files'; readonly files: Readonly<Record<PieceCode, string>> };

/** Another source that carries the same theme; tried after the primary source. */
export interface PieceThemeReference {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly source: string;
  readonly sourceUrl: string;
  readonly extension: 'svg' | 'png';
  readonly assetSource: PieceThemeAssetSource;
}

export interface RuntimePieceThemeDefinition extends PieceThemeMetadata {
  readonly kind: 'open' | 'local';
  readonly extension: 'svg' | 'png';
  readonly assetSource: PieceThemeAssetSource;
  readonly mirrors?: readonly PieceThemeReference[];
}

export interface LocalPieceThemeDefinition extends RuntimePieceThemeDefinition {
  readonly kind: 'local';
}

type PieceThemeAssetPhase = 'disabled' | 'idle' | 'downloading' | 'ready' | 'failed';

export interface PieceThemeAssetStatus {
  readonly phase: PieceThemeAssetPhase;
  readonly ready: number;
  readonly total: number;
  readonly error: string | null;
}

export interface PieceThemeCatalogResponse {
  readonly themes: readonly PieceThemeCatalogEntry[];
  readonly status: PieceThemeAssetStatus;
}

/** A theme and the colour variants that recolour it, in catalog order. */
export interface PieceThemeFamily {
  readonly base: PieceThemeCatalogEntry;
  readonly variants: readonly PieceThemeCatalogEntry[];
}
