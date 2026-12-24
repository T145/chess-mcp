import type { PieceThemeAssetStatus } from './pieceThemes.js';

/** Provenance shared by every board and backdrop this catalog ships. */
interface BoardThemeMetadata {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly source: string;
  readonly sourceUrl: string;
}

/** Extra artwork published beside a board's drop or event render. */
export interface BoardArtwork {
  /** 2x2 square preview used by the board picker. */
  readonly preview?: string;
  /** 1024 px board surface render for a 3D board. */
  readonly board3d?: string;
  /** Transparent coordinate overlay for the 3D board surface. */
  readonly coordinates?: string;
}

export type BoardArtKind = keyof BoardArtwork;

/**
 * A board's square colours, plus the texture Chess.com renders for the same
 * style. The colours alone are enough to play on, so a board stays usable before
 * its texture has downloaded.
 */
export interface BoardThemeDefinition extends BoardThemeMetadata {
  readonly light: string;
  readonly dark: string;
  /** Chess.com board-library texture slug; null for a drop board. */
  readonly texture: string | null;
  /** Set when the board ships with a monthly drop: one 1600 px board render. */
  readonly drop?: { readonly id: string; readonly file: '200.png' | '200.jpg' };
  /** Full-board render for a named theme folder; drop boards use `drop`. */
  readonly image?: string;
  /** Extra artwork published in the drop or event folder. */
  readonly art?: BoardArtwork;
}

/** One artwork file for a backdrop, with an explicit source URL when it has one. */
export interface BoardBackgroundImage {
  readonly file: 'background.png' | 'background.jpg' | 'background.jpeg';
  readonly url?: string;
}

/**
 * A backdrop drawn behind the board. Monthly drop art resolves by catalog id;
 * an event or library backdrop carries its full source `url` instead. A theme
 * with separate in-game artwork carries the alternate source in `game`.
 */
export interface BoardBackgroundDefinition extends BoardThemeMetadata, BoardBackgroundImage {
  readonly game?: BoardBackgroundImage;
}

/** A board as sent to the web app; URLs are null until their files are ready. */
export interface BoardThemeEntry extends BoardThemeDefinition {
  readonly textureUrl: string | null;
  readonly previewUrl: string | null;
  readonly board3dUrl: string | null;
  readonly coordinatesUrl: string | null;
}

/** A backdrop as sent to the web app, with its served artwork URLs. */
export interface BoardBackgroundEntry
  extends BoardThemeMetadata, Omit<BoardBackgroundImage, 'url'> {
  readonly url: string;
  /** Served in-game artwork, set when the theme swaps art in a game or course. */
  readonly gameUrl?: string;
}

export interface BoardCatalogResponse {
  readonly themes: readonly BoardThemeEntry[];
  readonly backgrounds: readonly BoardBackgroundEntry[];
  readonly status: PieceThemeAssetStatus;
}
