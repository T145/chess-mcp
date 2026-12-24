import { CATALOG_PIECE_THEMES } from './pieceThemeCatalog.js';
import { PIECE_CODES } from './pieceThemeTypes.js';
import type {
  LocalPieceThemeDefinition,
  PieceCode,
  PieceColor,
  PieceKind,
  PieceThemeCatalogEntry,
  PieceThemeCatalogResponse,
  PieceThemeFamily,
  RuntimePieceThemeDefinition
} from './pieceThemeTypes.js';

export { PIECE_CODES };
export type {
  PieceCode,
  PieceColor,
  PieceFileNaming,
  PieceKind,
  PieceThemeAssetStatus,
  PieceThemeCatalogEntry,
  PieceThemeCatalogResponse,
  PieceThemeFamily,
  PieceThemeReference,
  RuntimePieceThemeDefinition
} from './pieceThemeTypes.js';

const PIECE_KEYS: Record<PieceColor, Record<PieceKind, PieceCode>> = {
  white: { k: 'wK', q: 'wQ', r: 'wR', b: 'wB', n: 'wN', p: 'wP' },
  black: { k: 'bK', q: 'bQ', r: 'bR', b: 'bB', n: 'bN', p: 'bP' }
};

export function pieceCode(color: PieceColor, kind: PieceKind): PieceCode {
  return PIECE_KEYS[color][kind];
}

/** The default theme for new and migrated profiles. */
export const DEFAULT_PIECE_THEME_ID = 'chesscom-neo';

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

/**
 * Wolf Boese's Neo Angle, sold from neuedeutsche.com rather than hosted in a
 * repository. Its twelve files answer at one flat path, so they are listed here
 * instead of being derived from a folder.
 */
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
 * — so it resolves like a cosmetic set, not as a single catalog id. Its twelve
 * URLs fit no folder convention, so it is listed here.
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

/** Every set the asset service downloads: the catalog rows and the two sets above. */
export const RUNTIME_PIECE_THEMES: readonly RuntimePieceThemeDefinition[] = [
  ...CATALOG_PIECE_THEMES,
  NEO_ANGLE_PIECE_THEME,
  BEAST_GAMES_PIECE_THEME
];

/** Retired ids kept as aliases so saved preferences move to their surviving entry. */
const PIECE_THEME_ALIASES: Readonly<Record<string, string>> = {
  default: DEFAULT_PIECE_THEME_ID,
  'chesscom-alpha': 'lichess-alpha',
  'jbkunst-leipzig': 'lichess-leipzig',
  'sharechess-caliente': 'lichess-caliente',
  'sharechess-cardinal': 'lichess-cardinal',
  'sharechess-companion': 'lichess-companion',
  'sharechess-dubrovny': 'lichess-dubrovny',
  'sharechess-fantasy': 'fantasy',
  'sharechess-gioco': 'lichess-gioco',
  'sharechess-horsey': 'lichess-horsey',
  'sharechess-kosal': 'lichess-kosal',
  'sharechess-shapes': 'shapes',
  'sharechess-spatial': 'spatial',
  'sharechess-tagged': 'sharechess-libra',
  'pychess-alfonso': 'sharechess-alfonso-x',
  'pychess-alila': 'sharechess-symmetric',
  'pychess-libra': 'sharechess-libra',
  'pychess-magnetic': 'sharechess-magnetic',
  'pychess-pirat': 'sharechess-pirat'
};

/** The current id for a saved preference, including ids retired by deduplication. */
export function canonicalPieceThemeId(id: string): string {
  return PIECE_THEME_ALIASES[id] ?? id;
}

/** True for an id that names one of the piece sets this build knows about. */
export function isPieceThemeId(value: string): boolean {
  return RUNTIME_PIECE_THEMES.some((theme) => theme.id === value);
}

export function pieceThemeEntry(
  theme: Readonly<RuntimePieceThemeDefinition>,
  baseUrl?: string
): PieceThemeCatalogEntry {
  return {
    id: theme.id,
    name: theme.name,
    author: theme.author,
    license: theme.license,
    licenseUrl: theme.licenseUrl,
    source: theme.source,
    sourceUrl: theme.sourceUrl,
    ...(theme.variantOf === undefined ? {} : { variantOf: theme.variantOf }),
    kind: theme.kind,
    baseUrl: baseUrl ?? `/piece-theme-assets/${theme.id}`,
    extension: theme.extension
  };
}

/**
 * Groups the catalog into base themes plus their colour variants, so one tile
 * can stand for a whole family. A recolour of a recolour joins the set the
 * chain ends at, and a variant whose base is missing stands alone rather than
 * vanishing.
 */
export function pieceThemeFamilies(themes: readonly PieceThemeCatalogEntry[]): PieceThemeFamily[] {
  const byId = new Map(themes.map((theme) => [theme.id, theme]));

  /** Walks the recolour chain to the set whose art it ultimately redraws. */
  function baseOf(theme: PieceThemeCatalogEntry): PieceThemeCatalogEntry {
    const walked = new Set<string>([theme.id]);
    let current = theme;
    let parent = current.variantOf === undefined ? undefined : byId.get(current.variantOf);
    while (parent !== undefined && !walked.has(parent.id)) {
      walked.add(parent.id);
      current = parent;
      parent = current.variantOf === undefined ? undefined : byId.get(current.variantOf);
    }
    return current;
  }

  const variants = new Map<string, PieceThemeCatalogEntry[]>();
  const bases: PieceThemeCatalogEntry[] = [];
  for (const theme of themes) {
    const base = baseOf(theme);
    if (base === theme) {
      bases.push(theme);
      continue;
    }
    const siblings = variants.get(base.id);
    if (siblings === undefined) variants.set(base.id, [theme]);
    else siblings.push(theme);
  }

  return bases.map((base) => ({ base, variants: variants.get(base.id) ?? [] }));
}

/** Catalog with the default theme, used for the first paint before the API answers. */
export function basePieceThemeCatalog(): PieceThemeCatalogResponse {
  const defaultTheme = RUNTIME_PIECE_THEMES.find((theme) => theme.id === DEFAULT_PIECE_THEME_ID);
  return {
    themes: defaultTheme === undefined ? [] : [pieceThemeEntry(defaultTheme)],
    status: {
      phase: 'disabled',
      ready: 0,
      total: RUNTIME_PIECE_THEMES.length,
      error: null
    }
  };
}
