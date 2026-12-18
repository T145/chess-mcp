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

const PIECE_KEYS: Record<PieceColor, Record<PieceKind, PieceCode>> = {
  white: { k: 'wK', q: 'wQ', r: 'wR', b: 'wB', n: 'wN', p: 'wP' },
  black: { k: 'bK', q: 'bQ', r: 'bR', b: 'bB', n: 'bN', p: 'bP' }
};

export function pieceCode(color: PieceColor, kind: PieceKind): PieceCode {
  return PIECE_KEYS[color][kind];
}

interface PieceThemeMetadata {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly source: string;
  readonly sourceUrl: string;
}

/** A resolved theme as sent to the web app. */
export interface BuiltinPieceThemeEntry extends PieceThemeMetadata {
  readonly kind: 'builtin';
}

interface RuntimePieceThemeEntry extends PieceThemeMetadata {
  readonly kind: 'open' | 'local';
  readonly baseUrl: string;
  readonly extension: 'svg' | 'png';
}

export type PieceThemeCatalogEntry = BuiltinPieceThemeEntry | RuntimePieceThemeEntry;

interface BuiltinPieceThemeDefinition extends PieceThemeMetadata {
  readonly kind: 'builtin';
}

type PieceThemeAssetSource =
  | { readonly type: 'lichess'; readonly directory: string }
  | { readonly type: 'chesscom'; readonly slug: string }
  | { readonly type: 'chesscomAssets'; readonly slug: string }
  | { readonly type: 'chesscomTheme'; readonly slug: string }
  | { readonly type: 'files'; readonly files: Readonly<Record<PieceCode, string>> };

export interface RuntimePieceThemeDefinition extends PieceThemeMetadata {
  readonly kind: 'open' | 'local';
  readonly extension: 'svg' | 'png';
  readonly assetSource: PieceThemeAssetSource;
}

interface OpenPieceThemeDefinition extends RuntimePieceThemeDefinition {
  readonly kind: 'open';
}

interface LocalPieceThemeDefinition extends RuntimePieceThemeDefinition {
  readonly kind: 'local';
}

export type PieceThemeDefinition = BuiltinPieceThemeDefinition | RuntimePieceThemeDefinition;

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

export const BUILTIN_PIECE_THEME: BuiltinPieceThemeDefinition = {
  id: 'default',
  name: 'Default',
  author: 'Colin M.L. Burnett (Cburnett)',
  license: 'CC BY-SA 3.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
  source: 'Wikimedia Commons',
  sourceUrl: 'https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces',
  kind: 'builtin'
};

function openTheme(
  id: string,
  name: string,
  author: string,
  license: string,
  licenseUrl: string,
  directory: string
): OpenPieceThemeDefinition {
  return {
    id,
    name,
    author,
    license,
    licenseUrl,
    source: 'Lichess',
    sourceUrl: `https://github.com/lichess-org/lila/tree/master/public/piece/${directory}`,
    kind: 'open',
    extension: 'svg',
    assetSource: { type: 'lichess', directory }
  };
}

const LICHESS_CC_BY_4 = 'https://creativecommons.org/licenses/by/4.0/';
const LICHESS_CC_BY_SA_4 = 'https://creativecommons.org/licenses/by-sa/4.0/';
const LICHESS_CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
const CHESS_ART_MIT = 'https://github.com/maurimo/chess-art/blob/main/LICENSE';

export const OPEN_PIECE_THEMES: readonly OpenPieceThemeDefinition[] = [
  openTheme(
    'chessnut',
    'Chessnut',
    'Alexis Luengas',
    'Apache-2.0',
    'https://github.com/LexLuengas/chessnut-pieces/blob/master/LICENSE.txt',
    'chessnut'
  ),
  openTheme('kiwen-suwi', 'Kiwen Suwi', 'neverRare', 'CC BY 4.0', LICHESS_CC_BY_4, 'kiwen-suwi'),
  openTheme('rhosgfx', 'Rhosgfx', 'RhosGFX', 'CC0 1.0', LICHESS_CC0, 'rhosgfx'),
  openTheme('papercut', 'Papercut', 'Nikolay Anzarov', 'CC BY 4.0', LICHESS_CC_BY_4, 'papercut'),
  openTheme('totoy', 'Totoy', 'Kosal Sen', 'CC BY 4.0', LICHESS_CC_BY_4, 'totoy'),
  openTheme('firi', 'Firi', 'James Faure', 'CC BY 4.0', LICHESS_CC_BY_4, 'firi'),
  openTheme('shapes', 'Shapes', 'flugsio', 'CC BY-SA 4.0', LICHESS_CC_BY_SA_4, 'shapes'),
  openTheme('fantasy', 'Fantasy', 'Maurizio Monge', 'MIT', CHESS_ART_MIT, 'fantasy'),
  openTheme('spatial', 'Spatial', 'Maurizio Monge', 'MIT', CHESS_ART_MIT, 'spatial'),
  openTheme('celtic', 'Celtic', 'Maurizio Monge', 'MIT', CHESS_ART_MIT, 'celtic')
];

function chesscomTheme(slug: string, name: string): LocalPieceThemeDefinition {
  return {
    id: `chesscom-${slug}`,
    name,
    author: 'Chess.com',
    license: 'All rights reserved',
    licenseUrl: 'https://www.chess.com/legal',
    source: 'Chess.com',
    sourceUrl: 'https://www.chess.com',
    kind: 'local',
    extension: 'png',
    assetSource: { type: 'chesscom', slug }
  };
}

/**
 * Board-library sets, resolved by slug. Three are left out on purpose: `classic`
 * duplicates the built-in Default art, `icy_sea` publishes white silhouette masks,
 * and `chesskid` is pixel-identical to `club` on all 12 pieces while never
 * publishing a 300 px render.
 */
const CHESSCOM_PIECE_THEMES: readonly LocalPieceThemeDefinition[] = [
  chesscomTheme('neo', 'NEO'),
  chesscomTheme('wood', 'Wood'),
  chesscomTheme('glass', 'Glass'),
  chesscomTheme('alpha', 'Alpha'),
  chesscomTheme('book', 'Book'),
  chesscomTheme('bubblegum', 'Bubblegum'),
  chesscomTheme('cases', 'Cases'),
  chesscomTheme('club', 'Club'),
  chesscomTheme('condal', 'Condal'),
  chesscomTheme('dash', 'Dash'),
  chesscomTheme('game_room', 'Game Room'),
  chesscomTheme('gothic', 'Gothic'),
  chesscomTheme('graffiti', 'Graffiti'),
  chesscomTheme('light', 'Light'),
  chesscomTheme('lolz', 'Lolz'),
  chesscomTheme('marble', 'Marble'),
  chesscomTheme('maya', 'Maya'),
  chesscomTheme('metal', 'Metal'),
  chesscomTheme('modern', 'Modern'),
  chesscomTheme('nature', 'Nature'),
  chesscomTheme('newspaper', 'Newspaper'),
  chesscomTheme('ocean', 'Ocean'),
  chesscomTheme('sky', 'Sky'),
  chesscomTheme('space', 'Space'),
  chesscomTheme('tigers', 'Tigers'),
  chesscomTheme('tournament', 'Tournament'),
  chesscomTheme('vintage', 'Vintage'),
  chesscomTheme('8_bit', '8 Bit'),
  chesscomTheme('neo_wood', 'Neo Wood'),
  chesscomTheme('neon', 'Neon'),
  chesscomTheme('3d_chesskid', '3D Chesskid'),
  chesscomTheme('3d_plastic', '3D Plastic'),
  chesscomTheme('3d_staunton', '3D Staunton'),
  chesscomTheme('3d_wood', '3D Wood'),
  chesscomTheme('clash_chess', 'Clash Chess'),
  chesscomTheme('dark', 'Dark'),
  chesscomTheme('blindfold', 'Blindfold'),
  chesscomTheme('luca', 'Luca'),
  chesscomTheme('bases', 'Bases')
];

/**
 * Chess.com publishes two kinds of piece art. Board-library sets (the list above)
 * are name-derived: `<slug>/<size>/<piece>.png` under `images.chesscomfiles.com`.
 * Cosmetic sets are not — they use Chess.com's "theme-assets" strategy, where the
 * browser is handed explicit URLs keyed by an opaque five-character catalog id,
 * served from `assets-themes.chess.com/image/<id>/<size>/<piece>.png`. Nothing in
 * the id spells its theme name, so each set is a deliberate addition here.
 */
function chesscomCosmeticTheme(id: string, name: string, slug: string): LocalPieceThemeDefinition {
  return {
    id,
    name,
    author: 'Chess.com',
    license: 'All rights reserved',
    licenseUrl: 'https://www.chess.com/legal',
    source: 'Chess.com',
    sourceUrl: 'https://www.chess.com',
    kind: 'local',
    extension: 'png',
    assetSource: { type: 'chesscomAssets', slug }
  };
}

/**
 * Seasonal sets, given out for beating a month's bots. Chess.com retires each
 * drop, after which its slug stops resolving; a copy already in the local theme
 * cache keeps working, and a dead slug only costs that one set.
 *
 * Names: the two confirmed with Chess.com's own announcements keep their titles.
 * Every other set is named for the drop month the archive first saw it in, using
 * the official monthly-bot title when that month has one and the plain month
 * otherwise; ` II` disambiguates the several piece variants one drop ships. The
 * month is Wayback's first capture, which for a monthly drop lands on release day.
 * Holiday drops take the holiday's name where the art leaves no doubt — jack-o'-
 * lantern kings for Halloween 2024 and 2025, a heart-collared king for Valentine's
 * 2025 — while sets whose art is distinctive but whose title never surfaced keep
 * the month (September 2025 pixel art, November 2025's heraldic king, May 2026).
 *
 * Curation: the host also serves junk alongside the drop art, and it is dropped
 * here rather than shipped as a look-alike theme. Rejected after comparing every
 * piece against the sets this catalog already carries:
 *   - copies of NEO (`5r77j`, `789c2`, `x7aaj`, `ejgfv`, `pxaxj`), 10-12 of 12
 *     pieces within a few RGB units of `chesscom-neo`;
 *   - copies of NEO Angle (`896kb`, `8qetl`), likewise against `chesscom-neo_angle`;
 *   - half-built sets (`b7rof`, `nzmam`, `fccun`, `upee6`, `l80qe`), which mix NEO
 *     pieces with art shared verbatim between them, or do not publish all 12.
 * `qmhri` is the odd one out: a distinct silver 3D set released in Band Class's
 * month but unrelated to it, so it keeps a descriptive name.
 */
export const CHESSCOM_COSMETIC_PIECE_THEMES: readonly LocalPieceThemeDefinition[] = [
  // Confirmed titles.
  chesscomCosmeticTheme('chesscom-band-class', 'Band Class', 'ca09k'),
  chesscomCosmeticTheme('chesscom-endgame-heroes', 'Endgame Heroes', 'zsao7'),

  // 2024 drops.
  chesscomCosmeticTheme('chesscom-esonb', 'July 2024', 'esonb'),
  chesscomCosmeticTheme('chesscom-uf7ut', 'August 2024', 'uf7ut'),
  chesscomCosmeticTheme('chesscom-739bu', 'Halloween 2024', '739bu'),

  // 2025 drops.
  chesscomCosmeticTheme('chesscom-nojqd', "Valentine's 2025", 'nojqd'),
  chesscomCosmeticTheme('chesscom-tlwah', 'March 2025', 'tlwah'),
  chesscomCosmeticTheme('chesscom-2ftt9', 'April 2025', '2ftt9'),
  chesscomCosmeticTheme('chesscom-oss5o', 'May 2025', 'oss5o'),
  chesscomCosmeticTheme('chesscom-ahyl1', 'June 2025', 'ahyl1'),
  chesscomCosmeticTheme('chesscom-nly9k', 'July 2025', 'nly9k'),
  chesscomCosmeticTheme('chesscom-qz4f8', 'August 2025', 'qz4f8'),
  chesscomCosmeticTheme('chesscom-uzhe8', 'September 2025', 'uzhe8'),
  chesscomCosmeticTheme('chesscom-c527p', 'Halloween 2025', 'c527p'),
  chesscomCosmeticTheme('chesscom-oplnf', 'November 2025', 'oplnf'),
  chesscomCosmeticTheme('chesscom-uc4sd', 'Holiday', 'uc4sd'),

  // 2026 drops.
  chesscomCosmeticTheme('chesscom-rdm8q', 'Winter Athletes', 'rdm8q'),
  chesscomCosmeticTheme('chesscom-4b7r9', 'Winter Athletes II', '4b7r9'),
  chesscomCosmeticTheme('chesscom-go4fk', 'K-Pop', 'go4fk'),
  chesscomCosmeticTheme('chesscom-rl8te', 'May 2026', 'rl8te'),
  chesscomCosmeticTheme('chesscom-foml5', 'May 2026 II', 'foml5'),
  chesscomCosmeticTheme('chesscom-s29db', 'Aliens', 's29db'),
  chesscomCosmeticTheme('chesscom-t9xbm', 'Aliens II', 't9xbm'),
  chesscomCosmeticTheme('chesscom-5juhe', 'The Woods', '5juhe'),
  chesscomCosmeticTheme('chesscom-g08ph', 'The Odyssey', 'g08ph'),
  chesscomCosmeticTheme('chesscom-qmhri', '3D Silver', 'qmhri'),
  chesscomCosmeticTheme('chesscom-uqihi', 'Cryptids', 'uqihi'),
  chesscomCosmeticTheme('chesscom-nw662', 'Grand Chess Auto', 'nw662')
];

const NEO_ANGLE_BASE = 'https://neuedeutsche.com/pieces/piece-stroke-angle';

const NEO_ANGLE_FILES: Record<PieceCode, string> = {
  wK: `${NEO_ANGLE_BASE}-light-king.png`,
  wQ: `${NEO_ANGLE_BASE}-light-queen.png`,
  wR: `${NEO_ANGLE_BASE}-light-rook.png`,
  wB: `${NEO_ANGLE_BASE}-light-bishop.png`,
  wN: `${NEO_ANGLE_BASE}-light-knight.png`,
  wP: `${NEO_ANGLE_BASE}-light-pawn.png`,
  bK: `${NEO_ANGLE_BASE}-dark-king.png`,
  bQ: `${NEO_ANGLE_BASE}-dark-queen.png`,
  bR: `${NEO_ANGLE_BASE}-dark-rook.png`,
  bB: `${NEO_ANGLE_BASE}-dark-bishop.png`,
  bN: `${NEO_ANGLE_BASE}-dark-knight.png`,
  bP: `${NEO_ANGLE_BASE}-dark-pawn.png`
};

const NEO_ANGLE_PIECE_THEME: LocalPieceThemeDefinition = {
  id: 'chesscom-neo_angle',
  name: 'Neo Angle',
  author: 'Wolf Bōese (NeueDeutsche)',
  license: 'All rights reserved',
  licenseUrl: 'https://neuedeutsche.com/neo-angle/',
  source: 'NeueDeutsche',
  sourceUrl: 'https://neuedeutsche.com/neo-angle/',
  kind: 'local',
  extension: 'png',
  assetSource: { type: 'files', files: NEO_ANGLE_FILES }
};

/**
 * The Trap Door Chess edition's Beast Games set. Chess.com publishes it as a
 * named folder — `assets-themes.chess.com/image/pieces/trap_door/<size>/<piece>.png`
 * — so it resolves like a cosmetic set, not as a single catalog id.
 */
const BEAST_GAMES_PIECE_THEME: LocalPieceThemeDefinition = {
  id: 'chesscom-beast-games',
  name: 'Beast Games',
  author: 'Chess.com',
  license: 'All rights reserved',
  licenseUrl: 'https://www.chess.com/legal',
  source: 'Chess.com',
  sourceUrl: 'https://www.chess.com/variants/trap-door',
  kind: 'local',
  extension: 'png',
  assetSource: { type: 'chesscomTheme', slug: 'trap_door' }
};

export const LOCAL_PIECE_THEMES: readonly LocalPieceThemeDefinition[] = [
  ...CHESSCOM_PIECE_THEMES,
  ...CHESSCOM_COSMETIC_PIECE_THEMES,
  NEO_ANGLE_PIECE_THEME,
  BEAST_GAMES_PIECE_THEME
];

export const RUNTIME_PIECE_THEMES: readonly RuntimePieceThemeDefinition[] = [
  ...OPEN_PIECE_THEMES,
  ...LOCAL_PIECE_THEMES
];

const ALL_PIECE_THEMES: readonly PieceThemeDefinition[] = [
  BUILTIN_PIECE_THEME,
  ...RUNTIME_PIECE_THEMES
];

/** True for an id that names one of the piece sets this build knows about. */
export function isPieceThemeId(value: string): boolean {
  return ALL_PIECE_THEMES.some((theme) => theme.id === value);
}

export function pieceThemeEntry(
  theme: Readonly<PieceThemeDefinition>,
  baseUrl?: string
): PieceThemeCatalogEntry {
  const metadata: PieceThemeMetadata = {
    id: theme.id,
    name: theme.name,
    author: theme.author,
    license: theme.license,
    licenseUrl: theme.licenseUrl,
    source: theme.source,
    sourceUrl: theme.sourceUrl
  };
  if (theme.kind === 'open') {
    return {
      ...metadata,
      kind: 'open',
      baseUrl: baseUrl ?? `/piece-theme-assets/${theme.id}`,
      extension: theme.extension
    };
  }
  if (theme.kind === 'local') {
    return {
      ...metadata,
      kind: 'local',
      baseUrl: baseUrl ?? `/piece-theme-assets/${theme.id}`,
      extension: theme.extension
    };
  }
  return { ...metadata, kind: 'builtin' };
}

/** Catalog with only the always-available built-in set. */
export function basePieceThemeCatalog(): PieceThemeCatalogResponse {
  return {
    themes: [pieceThemeEntry(BUILTIN_PIECE_THEME)],
    status: {
      phase: 'disabled',
      ready: 0,
      total: RUNTIME_PIECE_THEMES.length,
      error: null
    }
  };
}
