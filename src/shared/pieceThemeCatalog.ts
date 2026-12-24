/**
 * The piece sets the catalog downloads: where each one's folder lives, who to
 * credit for it, the set a recolour hangs off, and the mirrors that carry the
 * same art. The two sets whose asset URLs suit no folder convention are defined
 * by hand in `pieceThemes.ts`.
 */
import type {
  PieceThemeCredit,
  PieceThemeReference,
  RuntimePieceThemeDefinition
} from './pieceThemeTypes.js';

import {
  CHESS_COM,
  MAURIZIO_MONGE,
  ALEXIS_LUENGAS,
  JAMES_FAURE,
  NEVERRARE,
  NIKOLAY_ANZAROV,
  RHOSGFX,
  FLUGSIO,
  KOSAL_SEN,
  COMMUNITY,
  COMMUNITY_2,
  CHESS24_COM,
  DANIELA_DI_LENA,
  ENPASSANT_DK_CHESS_FONTS,
  MICROSOFT_EDGE_TESTDRIVE_CHESS_DEMO,
  UNKNOWN,
  KMAR,
  ERIC_BENTZEN,
  CADEREK,
  AVI,
  JERRY_S,
  SADSNAKE1,
  COLIN_M_L_BURNETT,
  STYLE_7,
  MICHA_FUDALEJ_CHESSBOART,
  DAVID_L_BROWN,
  FEJFAR,
  UNKNOWN_2,
  CHAM_MICHAEL1241,
  ARMANDO_HERNANDEZ_MARROQUIN,
  USOLANDO,
  ARMANDO_HERNANDEZ_MARROQUIN_2,
  BLUNDER_REIGN,
  MAXIME_CHUPIN,
  PIROUETTI,
  THEREALQTPI,
  REILLY_CRAIG,
  TAMER_KARATEKIN,
  RANDALL_MUNROE,
  PYCHESS,
  ARMANDO_HERNANDEZ_MARROQUIN_3,
  JORDAN_ALFARISHY,
  ERIC_BENTZEN_2,
  LEONID_GORDENIN_AVI,
  MATTHIEU_LESCHEMELLE_ARMANDO_HERNANDEZ_MARROQUIN,
  SIZENKO_ALEXANDER_AKA_STYLE_7,
  ALEXIS_LUENGAS_2,
  ZACH_BOGART,
  VINCENT_TELLIER,
  MAURIZIO_MONGE_2,
  DG_RA,
  THE_LILA_AUTHORS,
  ICON_54,
  PHILATYPE,
  MONIKA_BERGER,
  KLAUS_WOLF,
  PIROUETTI_2,
  SHARECHESS_CONTRIBUTORS,
  THEREALQTPI_2,
  ZAPHROZ,
  ALASTAIR_SCOTT,
  REILLY_CRAIG_2,
  SERGEY_SAAKYAN,
  FLUGSIO_2,
  CHRISTOPH_WIRTH,
  THE_LICHOBILE_AUTHORS,
  KAISERZHARKHAN,
  ALAN_COWDEROY,
  BENJAMIN_KINARD,
  HANS_BODLAENDER,
  VECON,
  VLADIMIR_NIKOLIC
} from './pieceThemeCredits.js';

/** Chess.com's board-library sets: `<slug>/<size>/<piece>.png`, 300 px first. */
function chesscom(
  id: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  const slug = id.replace(/^chesscom-/u, '');
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'Chess.com',
    sourceUrl: 'https://www.chess.com',
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'local',
    extension: 'png',
    assetSource: { type: 'chesscom', slug }
  };
}

/** Chess.com's cosmetic sets: keyed by an opaque catalog id, never by name. */
function chesscomAssets(
  id: string,
  slug: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'Chess.com',
    sourceUrl: 'https://www.chess.com',
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'local',
    extension: 'png',
    assetSource: { type: 'chesscomAssets', slug }
  };
}

function lichess(
  id: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  // A set's folder is its id without the source's prefix.
  const directory = id.replace(/^lichess-/u, '');
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'Lichess',
    sourceUrl: `https://github.com/lichess-org/lila/tree/master/public/piece/${directory}`,
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'open',
    extension: 'svg',
    assetSource: {
      type: 'folder',
      url: `https://raw.githubusercontent.com/lichess-org/lila/master/public/piece/${directory}/`,
      naming: 'wK'
    }
  };
}

/** ShareChess names a piece `<piece><colour>`: `kw.svg` is the white king. */
function sharechess(
  id: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  // A set's folder is its id without the source's prefix.
  const directory = id.replace(/^sharechess-/u, '');
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'ShareChess',
    sourceUrl: `https://github.com/sharechess/sharechess/tree/main/public/pieces/${directory}`,
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'local',
    extension: 'svg',
    assetSource: {
      type: 'folder',
      url: `https://raw.githubusercontent.com/sharechess/sharechess/main/public/pieces/${directory}/`,
      naming: 'kw'
    }
  };
}

/** PyChess names a piece `<colour><piece>`: `wk.svg` is the white king. */
function pychess(
  id: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  // A set's folder is its id without the source's prefix.
  const directory = id.replace(/^pychess-/u, '');
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'PyChess',
    sourceUrl: `https://github.com/pychess/pychess/tree/master/pieces/${directory}`,
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'local',
    extension: 'svg',
    assetSource: {
      type: 'folder',
      url: `https://raw.githubusercontent.com/pychess/pychess/master/pieces/${directory}/`,
      naming: 'wk'
    }
  };
}

function chessboardjs(
  id: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  // A set's folder is its id without the source's prefix.
  const directory = id.replace(/^jbkunst-/u, '');
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'chessboardjs themes',
    sourceUrl: `https://github.com/jbkunst/chessboardjs-themes/tree/master/chesspieces/${directory}`,
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'local',
    extension: 'png',
    assetSource: {
      type: 'folder',
      url: `https://raw.githubusercontent.com/jbkunst/chessboardjs-themes/master/chesspieces/${directory}/`,
      naming: 'wK'
    }
  };
}

function kmar(
  id: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  // A set's folder is its id without the source's prefix.
  const directory = id.replace(/^kmar-/u, '');
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'kmar',
    sourceUrl: `https://github.com/kmar/chess_svg_piece_sets/tree/main/${directory}`,
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'local',
    extension: 'svg',
    assetSource: {
      type: 'folder',
      url: `https://raw.githubusercontent.com/kmar/chess_svg_piece_sets/main/${directory}/`,
      naming: 'wk'
    }
  };
}

/** GitHub spells a piece out: `WhiteKing.svg`. */
function ansuz(
  id: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'GitHub',
    sourceUrl: `https://github.com/GaiusHalley/ansuz/tree/main/pieces`,
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'local',
    extension: 'svg',
    assetSource: {
      type: 'folder',
      url: `https://raw.githubusercontent.com/GaiusHalley/ansuz/main/pieces/`,
      naming: 'WhiteKing'
    }
  };
}

function sahne(
  id: string,
  name: string,
  credit: PieceThemeCredit,
  variantOf?: string
): RuntimePieceThemeDefinition {
  return {
    id,
    name,
    author: credit.author,
    license: credit.license,
    licenseUrl: credit.licenseUrl,
    source: 'GitHub',
    sourceUrl: `https://github.com/BarioIsCoding/Sahne-Chess-Checkers-Pieces/tree/main/chess`,
    ...(variantOf === undefined ? {} : { variantOf }),
    kind: 'local',
    extension: 'svg',
    assetSource: {
      type: 'folder',
      url: `https://raw.githubusercontent.com/BarioIsCoding/Sahne-Chess-Checkers-Pieces/main/chess/`,
      naming: 'wk'
    }
  };
}

/** A duplicate row folded onto the entry that now carries the theme. */
function mirrorOf(theme: RuntimePieceThemeDefinition): PieceThemeReference {
  return {
    id: theme.id,
    name: theme.name,
    author: theme.author,
    license: theme.license,
    licenseUrl: theme.licenseUrl,
    source: theme.source,
    sourceUrl: theme.sourceUrl,
    extension: theme.extension,
    assetSource: theme.assetSource
  };
}

/** Attach the other sources that publish this entry's art. */
function withMirrors(
  theme: RuntimePieceThemeDefinition,
  mirrors: readonly RuntimePieceThemeDefinition[]
): RuntimePieceThemeDefinition {
  return { ...theme, mirrors: mirrors.map((mirror) => mirrorOf(mirror)) };
}

export const CATALOG_PIECE_THEMES: readonly RuntimePieceThemeDefinition[] = [
  // chesscom — 38 sets.
  chesscom('chesscom-3d_chesskid', '3D Chesskid', CHESS_COM),
  chesscom('chesscom-3d_plastic', '3D Plastic', CHESS_COM),
  chesscom('chesscom-3d_staunton', '3D Staunton', CHESS_COM),
  chesscom('chesscom-3d_wood', '3D Wood', CHESS_COM),
  chesscom('chesscom-8_bit', '8 Bit', CHESS_COM),
  chesscom('chesscom-bases', 'Bases', CHESS_COM),
  chesscom('chesscom-blindfold', 'Blindfold', CHESS_COM),
  chesscom('chesscom-book', 'Book', CHESS_COM),
  chesscom('chesscom-bubblegum', 'Bubblegum', CHESS_COM),
  chesscom('chesscom-cases', 'Cases', CHESS_COM),
  chesscom('chesscom-clash_chess', 'Clash Chess', CHESS_COM),
  chesscom('chesscom-club', 'Club', CHESS_COM),
  chesscom('chesscom-condal', 'Condal', CHESS_COM),
  chesscom('chesscom-dark', 'Dark', CHESS_COM),
  chesscom('chesscom-dash', 'Dash', CHESS_COM),
  chesscom('chesscom-game_room', 'Game Room', CHESS_COM),
  chesscom('chesscom-glass', 'Glass', CHESS_COM),
  chesscom('chesscom-gothic', 'Gothic', CHESS_COM),
  chesscom('chesscom-graffiti', 'Graffiti', CHESS_COM),
  chesscom('chesscom-light', 'Light', CHESS_COM),
  chesscom('chesscom-lolz', 'Lolz', CHESS_COM),
  chesscom('chesscom-luca', 'Luca', CHESS_COM),
  chesscom('chesscom-marble', 'Marble', CHESS_COM),
  chesscom('chesscom-maya', 'Maya', CHESS_COM),
  chesscom('chesscom-metal', 'Metal', CHESS_COM),
  chesscom('chesscom-modern', 'Modern', CHESS_COM),
  chesscom('chesscom-nature', 'Nature', CHESS_COM),
  chesscom('chesscom-neo', 'Neo', CHESS_COM),
  chesscom('chesscom-neo_wood', 'Neo Wood', CHESS_COM, 'chesscom-neo'),
  chesscom('chesscom-neon', 'Neon', CHESS_COM, 'chesscom-neo'),
  chesscom('chesscom-newspaper', 'Newspaper', CHESS_COM),
  chesscom('chesscom-ocean', 'Ocean', CHESS_COM),
  chesscom('chesscom-sky', 'Sky', CHESS_COM),
  chesscom('chesscom-space', 'Space', CHESS_COM),
  chesscom('chesscom-tigers', 'Tigers', CHESS_COM),
  chesscom('chesscom-tournament', 'Tournament', CHESS_COM),
  chesscom('chesscom-vintage', 'Vintage', CHESS_COM),
  chesscom('chesscom-wood', 'Wood', CHESS_COM),
  // chesscomAssets — 28 sets, most of them Neo recolours.
  chesscomAssets('chesscom-qmhri', 'qmhri', '3D Silver', CHESS_COM),
  chesscomAssets('chesscom-s29db', 's29db', 'Aliens', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-t9xbm', 't9xbm', 'Aliens II', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-2ftt9', '2ftt9', 'April 2025', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-uf7ut', 'uf7ut', 'August 2024', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-qz4f8', 'qz4f8', 'August 2025', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-band-class', 'ca09k', 'Band Class', CHESS_COM),
  chesscomAssets('chesscom-uqihi', 'uqihi', 'Cryptids', CHESS_COM),
  chesscomAssets('chesscom-endgame-heroes', 'zsao7', 'Endgame Heroes', CHESS_COM),
  chesscomAssets('chesscom-nw662', 'nw662', 'Grand Chess Auto', CHESS_COM),
  chesscomAssets('chesscom-739bu', '739bu', 'Halloween 2024', CHESS_COM),
  chesscomAssets('chesscom-c527p', 'c527p', 'Halloween 2025', CHESS_COM, 'chesscom-739bu'),
  chesscomAssets('chesscom-uc4sd', 'uc4sd', 'Holiday', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-esonb', 'esonb', 'July 2024', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-nly9k', 'nly9k', 'July 2025', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-ahyl1', 'ahyl1', 'June 2025', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-go4fk', 'go4fk', 'K-Pop', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-tlwah', 'tlwah', 'March 2025', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-oss5o', 'oss5o', 'May 2025', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-rl8te', 'rl8te', 'May 2026', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-foml5', 'foml5', 'May 2026 II', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-oplnf', 'oplnf', 'November 2025', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-uzhe8', 'uzhe8', 'September 2025', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-g08ph', 'g08ph', 'The Odyssey', CHESS_COM),
  chesscomAssets('chesscom-5juhe', '5juhe', 'The Woods', CHESS_COM),
  chesscomAssets('chesscom-nojqd', 'nojqd', "Valentine's 2025", CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-rdm8q', 'rdm8q', 'Winter Athletes', CHESS_COM, 'chesscom-neo'),
  chesscomAssets('chesscom-4b7r9', '4b7r9', 'Winter Athletes II', CHESS_COM, 'chesscom-neo'),
  // lichess — 41 sets.
  withMirrors(lichess('lichess-alpha', 'Alpha', ERIC_BENTZEN), [
    chesscom('chesscom-alpha', 'Alpha (Chess.com)', CHESS_COM)
  ]),
  lichess('lichess-anarcandy', 'Anarcandy', CADEREK),
  withMirrors(lichess('lichess-caliente', 'Caliente', AVI), [
    sharechess('sharechess-caliente', 'Caliente (ShareChess)', LEONID_GORDENIN_AVI)
  ]),
  lichess('lichess-california', 'California', JERRY_S),
  withMirrors(lichess('lichess-cardinal', 'Cardinal', SADSNAKE1), [
    sharechess('sharechess-cardinal', 'Cardinal (ShareChess)', SADSNAKE1)
  ]),
  lichess('lichess-cburnett', 'Cburnett', COLIN_M_L_BURNETT),
  lichess('celtic', 'Celtic', MAURIZIO_MONGE),
  lichess('lichess-chess7', 'Chess7', STYLE_7),
  lichess('lichess-chessboart', 'Chessboart', MICHA_FUDALEJ_CHESSBOART),
  lichess('chessnut', 'Chessnut', ALEXIS_LUENGAS),
  withMirrors(lichess('lichess-companion', 'Companion', DAVID_L_BROWN), [
    sharechess('sharechess-companion', 'Companion (ShareChess)', DAVID_L_BROWN)
  ]),
  lichess('lichess-cooke', 'Cooke', FEJFAR),
  withMirrors(lichess('lichess-dubrovny', 'Dubrovny', SADSNAKE1), [
    sharechess('sharechess-dubrovny', 'Dubrovny (ShareChess)', SADSNAKE1)
  ]),
  withMirrors(lichess('fantasy', 'Fantasy', MAURIZIO_MONGE), [
    sharechess('sharechess-fantasy', 'Fantasy (ShareChess)', MAURIZIO_MONGE_2)
  ]),
  lichess('firi', 'Firi', JAMES_FAURE),
  lichess('lichess-fresca', 'Fresca', SADSNAKE1),
  withMirrors(lichess('lichess-gioco', 'Gioco', SADSNAKE1), [
    sharechess('sharechess-gioco', 'Gioco (ShareChess)', SADSNAKE1)
  ]),
  lichess('lichess-governor', 'Governor', UNKNOWN_2),
  withMirrors(lichess('lichess-horsey', 'Horsey', CHAM_MICHAEL1241), [
    sharechess('sharechess-horsey', 'Horsey (ShareChess)', CHAM_MICHAEL1241)
  ]),
  lichess('lichess-icpieces', 'Icpieces', SADSNAKE1),
  lichess('kiwen-suwi', 'Kiwen Suwi', NEVERRARE),
  withMirrors(lichess('lichess-kosal', 'Kosal', UNKNOWN_2), [
    sharechess('sharechess-kosal', 'Kosal (ShareChess)', PHILATYPE)
  ]),
  withMirrors(lichess('lichess-leipzig', 'Leipzig', ARMANDO_HERNANDEZ_MARROQUIN), [
    chessboardjs('jbkunst-leipzig', 'Leipzig (chessboardjs)', ENPASSANT_DK_CHESS_FONTS)
  ]),
  lichess('lichess-letter', 'Letter', USOLANDO),
  lichess('lichess-maestro', 'Maestro', SADSNAKE1),
  lichess('lichess-merida', 'Merida', ARMANDO_HERNANDEZ_MARROQUIN_2),
  lichess('lichess-minimal-warmth', 'Minimal Warmth', BLUNDER_REIGN),
  lichess('lichess-mpchess', 'Mpchess', MAXIME_CHUPIN),
  lichess('papercut', 'Papercut', NIKOLAY_ANZAROV),
  lichess('lichess-pirouetti', 'Pirouetti', PIROUETTI),
  lichess('lichess-pixel', 'Pixel', THEREALQTPI),
  lichess('lichess-reillycraig', 'Reillycraig', REILLY_CRAIG),
  lichess('rhosgfx', 'Rhosgfx', RHOSGFX),
  lichess('lichess-riohacha', 'Riohacha', UNKNOWN_2),
  lichess('lichess-shahi-ivory-brown', 'Shahi Ivory Brown', TAMER_KARATEKIN),
  withMirrors(lichess('shapes', 'Shapes', FLUGSIO), [
    sharechess('sharechess-shapes', 'Shapes (ShareChess)', FLUGSIO_2)
  ]),
  withMirrors(lichess('spatial', 'Spatial', MAURIZIO_MONGE), [
    sharechess('sharechess-spatial', 'Spatial (ShareChess)', MAURIZIO_MONGE_2)
  ]),
  lichess('lichess-staunty', 'Staunty', SADSNAKE1),
  lichess('lichess-tatiana', 'Tatiana', SADSNAKE1),
  lichess('totoy', 'Totoy', KOSAL_SEN),
  lichess('lichess-xkcd', 'Xkcd', RANDALL_MUNROE),
  // sharechess — 235 sets (34 base sets and 201 recolours).
  sharechess('sharechess-adventurer', 'Adventurer', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-adventurer_berry',
    'Adventurer Berry',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-adventurer'
  ),
  sharechess(
    'sharechess-adventurer_brown',
    'Adventurer Brown',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-adventurer'
  ),
  sharechess(
    'sharechess-adventurer_grass',
    'Adventurer Grass',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-adventurer'
  ),
  sharechess('sharechess-alfarishy', 'Alfarishy', JORDAN_ALFARISHY),
  sharechess(
    'sharechess-alfarishy_berry',
    'Alfarishy Berry',
    JORDAN_ALFARISHY,
    'sharechess-alfarishy'
  ),
  sharechess(
    'sharechess-alfarishy_blue',
    'Alfarishy Blue',
    JORDAN_ALFARISHY,
    'sharechess-alfarishy'
  ),
  sharechess(
    'sharechess-alfarishy_pink',
    'Alfarishy Pink',
    JORDAN_ALFARISHY,
    'sharechess-alfarishy'
  ),
  withMirrors(sharechess('sharechess-alfonso-x', 'Alfonso X', ARMANDO_HERNANDEZ_MARROQUIN_3), [
    pychess('pychess-alfonso', 'Alfonso', PYCHESS)
  ]),
  sharechess(
    'sharechess-alfonso-x_brown',
    'Alfonso X Brown',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-alfonso-x'
  ),
  sharechess(
    'sharechess-alfonso-x_grape',
    'Alfonso X Grape',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-alfonso-x'
  ),
  sharechess(
    'sharechess-alfonso-x_toy',
    'Alfonso X Toy',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-alfonso-x'
  ),
  sharechess('sharechess-alpha_ink', 'Alpha Ink', ERIC_BENTZEN_2, 'lichess-alpha'),
  sharechess('sharechess-alpha_mint', 'Alpha Mint', ERIC_BENTZEN_2, 'lichess-alpha'),
  sharechess('sharechess-alpha_wood', 'Alpha Wood', ERIC_BENTZEN_2, 'lichess-alpha'),
  sharechess('sharechess-anarchy_candy', 'Anarchy Candy', CADEREK, 'lichess-anarcandy'),
  sharechess('sharechess-anarchy_fresh', 'Anarchy Fresh', CADEREK, 'lichess-anarcandy'),
  sharechess('sharechess-anarchy_halloween', 'Anarchy Halloween', CADEREK, 'lichess-anarcandy'),
  sharechess('sharechess-anarchy-plug_candy', 'Anarchy Plug Candy', CADEREK, 'lichess-anarcandy'),
  sharechess('sharechess-anarchy-plug_fresh', 'Anarchy Plug Fresh', CADEREK, 'lichess-anarcandy'),
  sharechess('sharechess-anarchy-plug_sepia', 'Anarchy Plug Sepia', CADEREK, 'lichess-anarcandy'),
  sharechess('sharechess-anarchy_sepia', 'Anarchy Sepia', CADEREK, 'lichess-anarcandy'),
  sharechess('sharechess-berlin', 'Berlin', ERIC_BENTZEN_2),
  sharechess('sharechess-berlin_blue', 'Berlin Blue', ERIC_BENTZEN_2, 'sharechess-berlin'),
  sharechess('sharechess-berlin_loulou', 'Berlin Loulou', ERIC_BENTZEN_2, 'sharechess-berlin'),
  sharechess('sharechess-berlin_maroon', 'Berlin Maroon', ERIC_BENTZEN_2, 'sharechess-berlin'),
  sharechess('sharechess-caliente_blue', 'Caliente Blue', LEONID_GORDENIN_AVI, 'lichess-caliente'),
  sharechess('sharechess-caliente_pink', 'Caliente Pink', LEONID_GORDENIN_AVI, 'lichess-caliente'),
  sharechess('sharechess-caliente_wood', 'Caliente Wood', LEONID_GORDENIN_AVI, 'lichess-caliente'),
  sharechess('sharechess-california_brown', 'California Brown', JERRY_S, 'lichess-california'),
  sharechess('sharechess-california_green', 'California Green', JERRY_S, 'lichess-california'),
  sharechess('sharechess-california_red', 'California Red', JERRY_S, 'lichess-california'),
  sharechess('sharechess-cardinal_blue', 'Cardinal Blue', SADSNAKE1, 'lichess-cardinal'),
  sharechess('sharechess-cardinal_brown', 'Cardinal Brown', SADSNAKE1, 'lichess-cardinal'),
  sharechess('sharechess-cardinal_green', 'Cardinal Green', SADSNAKE1, 'lichess-cardinal'),
  sharechess(
    'sharechess-cases_cocoa',
    'Cases Cocoa',
    MATTHIEU_LESCHEMELLE_ARMANDO_HERNANDEZ_MARROQUIN,
    'chesscom-cases'
  ),
  sharechess(
    'sharechess-cases_forest',
    'Cases Forest',
    MATTHIEU_LESCHEMELLE_ARMANDO_HERNANDEZ_MARROQUIN,
    'chesscom-cases'
  ),
  sharechess(
    'sharechess-cases_gray',
    'Cases Gray',
    MATTHIEU_LESCHEMELLE_ARMANDO_HERNANDEZ_MARROQUIN,
    'chesscom-cases'
  ),
  sharechess('sharechess-cburnett_blue', 'Cburnett Blue', COLIN_M_L_BURNETT, 'lichess-cburnett'),
  sharechess('sharechess-cburnett_brown', 'Cburnett Brown', COLIN_M_L_BURNETT, 'lichess-cburnett'),
  sharechess(
    'sharechess-cburnett_purple',
    'Cburnett Purple',
    COLIN_M_L_BURNETT,
    'lichess-cburnett'
  ),
  sharechess('sharechess-checkers', 'Checkers', CADEREK),
  sharechess('sharechess-checkers_cute', 'Checkers Cute', CADEREK, 'sharechess-checkers'),
  sharechess('sharechess-checkers_grape', 'Checkers Grape', CADEREK, 'sharechess-checkers'),
  sharechess('sharechess-checkers_wood', 'Checkers Wood', CADEREK, 'sharechess-checkers'),
  sharechess(
    'sharechess-chess7_calm',
    'Chess7 Calm',
    SIZENKO_ALEXANDER_AKA_STYLE_7,
    'lichess-chess7'
  ),
  sharechess(
    'sharechess-chess7_pink',
    'Chess7 Pink',
    SIZENKO_ALEXANDER_AKA_STYLE_7,
    'lichess-chess7'
  ),
  sharechess(
    'sharechess-chess7_yellow',
    'Chess7 Yellow',
    SIZENKO_ALEXANDER_AKA_STYLE_7,
    'lichess-chess7'
  ),
  sharechess('sharechess-chessnut_blue', 'Chessnut Blue', ALEXIS_LUENGAS_2, 'chessnut'),
  sharechess('sharechess-chessnut_brown', 'Chessnut Brown', ALEXIS_LUENGAS_2, 'chessnut'),
  sharechess('sharechess-chessnut_burgundy', 'Chessnut Burgundy', ALEXIS_LUENGAS_2, 'chessnut'),
  sharechess('sharechess-companion_cyan', 'Companion Cyan', DAVID_L_BROWN, 'lichess-companion'),
  sharechess(
    'sharechess-companion_eggplant',
    'Companion Eggplant',
    DAVID_L_BROWN,
    'lichess-companion'
  ),
  sharechess('sharechess-companion_red', 'Companion Red', DAVID_L_BROWN, 'lichess-companion'),
  sharechess(
    'sharechess-condal_cold',
    'Condal Cold',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'chesscom-condal'
  ),
  sharechess(
    'sharechess-condal_halloween',
    'Condal Halloween',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'chesscom-condal'
  ),
  sharechess(
    'sharechess-condal_mustard',
    'Condal Mustard',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'chesscom-condal'
  ),
  sharechess(
    'sharechess-condal_warm',
    'Condal Warm',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'chesscom-condal'
  ),
  sharechess('sharechess-dmuysi', 'Dmuysi', ZACH_BOGART),
  sharechess('sharechess-dmuysi_cotton', 'Dmuysi Cotton', ZACH_BOGART, 'sharechess-dmuysi'),
  sharechess('sharechess-dmuysi_kournikova', 'Dmuysi Kournikova', ZACH_BOGART, 'sharechess-dmuysi'),
  sharechess('sharechess-dmuysi_marzipan', 'Dmuysi Marzipan', ZACH_BOGART, 'sharechess-dmuysi'),
  sharechess('sharechess-dubrovny_brown', 'Dubrovny Brown', SADSNAKE1, 'lichess-dubrovny'),
  sharechess('sharechess-dubrovny_bw', 'Dubrovny Bw', SADSNAKE1, 'lichess-dubrovny'),
  sharechess('sharechess-dubrovny_green', 'Dubrovny Green', SADSNAKE1, 'lichess-dubrovny'),
  sharechess('sharechess-echiquier', 'Echiquier', VINCENT_TELLIER),
  sharechess(
    'sharechess-echiquier_flesh',
    'Echiquier Flesh',
    VINCENT_TELLIER,
    'sharechess-echiquier'
  ),
  sharechess(
    'sharechess-echiquier_grape',
    'Echiquier Grape',
    VINCENT_TELLIER,
    'sharechess-echiquier'
  ),
  sharechess('sharechess-echiquier_ink', 'Echiquier Ink', VINCENT_TELLIER, 'sharechess-echiquier'),
  sharechess('sharechess-fantasy_calm', 'Fantasy Calm', MAURIZIO_MONGE_2, 'fantasy'),
  sharechess('sharechess-fantasy_cold', 'Fantasy Cold', MAURIZIO_MONGE_2, 'fantasy'),
  sharechess('sharechess-fantasy_warm', 'Fantasy Warm', MAURIZIO_MONGE_2, 'fantasy'),
  sharechess('sharechess-fly-or-dream', 'Fly Or Dream', DG_RA),
  sharechess('sharechess-fly-or-dream_fire', 'Fly Or Dream Fire', DG_RA, 'sharechess-fly-or-dream'),
  sharechess(
    'sharechess-fly-or-dream_magic',
    'Fly Or Dream Magic',
    DG_RA,
    'sharechess-fly-or-dream'
  ),
  sharechess(
    'sharechess-fly-or-dream_rainbow',
    'Fly Or Dream Rainbow',
    DG_RA,
    'sharechess-fly-or-dream'
  ),
  sharechess('sharechess-fresca_camelot', 'Fresca Camelot', SADSNAKE1, 'lichess-fresca'),
  sharechess('sharechess-fresca_matisse', 'Fresca Matisse', SADSNAKE1, 'lichess-fresca'),
  sharechess('sharechess-fresca_zucchini', 'Fresca Zucchini', SADSNAKE1, 'lichess-fresca'),
  sharechess('sharechess-gioco_metal', 'Gioco Metal', SADSNAKE1, 'lichess-gioco'),
  sharechess('sharechess-gioco_purple', 'Gioco Purple', SADSNAKE1, 'lichess-gioco'),
  sharechess('sharechess-gioco_wood', 'Gioco Wood', SADSNAKE1, 'lichess-gioco'),
  sharechess('sharechess-governor_bw', 'Governor Bw', THE_LILA_AUTHORS, 'lichess-governor'),
  sharechess('sharechess-governor_patina', 'Governor Patina', THE_LILA_AUTHORS, 'lichess-governor'),
  sharechess('sharechess-governor_purple', 'Governor Purple', THE_LILA_AUTHORS, 'lichess-governor'),
  sharechess('sharechess-harlequin', 'Harlequin', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-harlequin_gold',
    'Harlequin Gold',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-harlequin'
  ),
  sharechess(
    'sharechess-harlequin_neon',
    'Harlequin Neon',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-harlequin'
  ),
  sharechess(
    'sharechess-harlequin_peach',
    'Harlequin Peach',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-harlequin'
  ),
  sharechess('sharechess-horsey_blue', 'Horsey Blue', CHAM_MICHAEL1241, 'lichess-horsey'),
  sharechess('sharechess-horsey_pink', 'Horsey Pink', CHAM_MICHAEL1241, 'lichess-horsey'),
  sharechess('sharechess-horsey_purple', 'Horsey Purple', CHAM_MICHAEL1241, 'lichess-horsey'),
  sharechess('sharechess-icon54', 'Icon54', ICON_54),
  sharechess('sharechess-icon54_brown', 'Icon54 Brown', ICON_54, 'sharechess-icon54'),
  sharechess('sharechess-icon54_gray', 'Icon54 Gray', ICON_54, 'sharechess-icon54'),
  sharechess('sharechess-icon54_neon', 'Icon54 Neon', ICON_54, 'sharechess-icon54'),
  sharechess('sharechess-icpieces_blue', 'Icpieces Blue', SADSNAKE1, 'lichess-icpieces'),
  sharechess('sharechess-icpieces_brown', 'Icpieces Brown', SADSNAKE1, 'lichess-icpieces'),
  sharechess('sharechess-icpieces_maroon', 'Icpieces Maroon', SADSNAKE1, 'lichess-icpieces'),
  sharechess('sharechess-kingdom', 'Kingdom', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-kingdom_blue',
    'Kingdom Blue',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-kingdom'
  ),
  sharechess(
    'sharechess-kingdom_brown',
    'Kingdom Brown',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-kingdom'
  ),
  sharechess(
    'sharechess-kingdom_sulu',
    'Kingdom Sulu',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-kingdom'
  ),
  sharechess('sharechess-kosal_blue', 'Kosal Blue', PHILATYPE, 'lichess-kosal'),
  sharechess('sharechess-kosal_red', 'Kosal Red', PHILATYPE, 'lichess-kosal'),
  sharechess('sharechess-kosal_violet', 'Kosal Violet', PHILATYPE, 'lichess-kosal'),
  sharechess(
    'sharechess-leipzig_berry',
    'Leipzig Berry',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'lichess-leipzig'
  ),
  sharechess(
    'sharechess-leipzig_nature',
    'Leipzig Nature',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'lichess-leipzig'
  ),
  sharechess(
    'sharechess-leipzig_niagara',
    'Leipzig Niagara',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'lichess-leipzig'
  ),
  sharechess('sharechess-letters', 'Letters', CADEREK),
  sharechess('sharechess-letters_cold', 'Letters Cold', CADEREK, 'sharechess-letters'),
  sharechess('sharechess-letters_dim', 'Letters Dim', CADEREK, 'sharechess-letters'),
  sharechess('sharechess-letters_warm', 'Letters Warm', CADEREK, 'sharechess-letters'),
  withMirrors(sharechess('sharechess-libra', 'Libra', SADSNAKE1), [
    pychess('pychess-libra', 'Libra', PYCHESS),
    sharechess('sharechess-tagged', 'Tagged', SHARECHESS_CONTRIBUTORS)
  ]),
  sharechess('sharechess-libra_plum', 'Libra Plum', SADSNAKE1, 'sharechess-libra'),
  sharechess('sharechess-libra_sea', 'Libra Sea', SADSNAKE1, 'sharechess-libra'),
  sharechess('sharechess-libra_wood', 'Libra Wood', SADSNAKE1, 'sharechess-libra'),
  sharechess('sharechess-line', 'Line', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-line_berry',
    'Line Berry',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-line'
  ),
  sharechess(
    'sharechess-line_purple',
    'Line Purple',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-line'
  ),
  sharechess('sharechess-line_toy', 'Line Toy', ARMANDO_HERNANDEZ_MARROQUIN_3, 'sharechess-line'),
  sharechess('sharechess-lucena', 'Lucena', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-lucena_blue',
    'Lucena Blue',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-lucena'
  ),
  sharechess(
    'sharechess-lucena_brown',
    'Lucena Brown',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-lucena'
  ),
  sharechess(
    'sharechess-lucena_pink',
    'Lucena Pink',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-lucena'
  ),
  sharechess('sharechess-maestro_blue', 'Maestro Blue', SADSNAKE1, 'chesscom-bases'),
  sharechess('sharechess-maestro_brown', 'Maestro Brown', SADSNAKE1, 'chesscom-bases'),
  sharechess('sharechess-maestro_pink', 'Maestro Pink', SADSNAKE1, 'chesscom-bases'),
  withMirrors(sharechess('sharechess-magnetic', 'Magnetic', ARMANDO_HERNANDEZ_MARROQUIN_3), [
    pychess('pychess-magnetic', 'Magnetic', PYCHESS)
  ]),
  sharechess(
    'sharechess-magnetic_brown',
    'Magnetic Brown',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-magnetic'
  ),
  sharechess(
    'sharechess-magnetic_lila',
    'Magnetic Lila',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-magnetic'
  ),
  sharechess(
    'sharechess-magnetic_orange',
    'Magnetic Orange',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-magnetic'
  ),
  sharechess('sharechess-mark', 'Mark', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-mark_brown',
    'Mark Brown',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-mark'
  ),
  sharechess(
    'sharechess-mark_grape',
    'Mark Grape',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-mark'
  ),
  sharechess(
    'sharechess-mark_green',
    'Mark Green',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-mark'
  ),
  sharechess('sharechess-marroquin', 'Marroquin', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-marroquin_eggplant',
    'Marroquin Eggplant',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-marroquin'
  ),
  sharechess(
    'sharechess-marroquin_rajah',
    'Marroquin Rajah',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-marroquin'
  ),
  sharechess(
    'sharechess-marroquin_toy',
    'Marroquin Toy',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-marroquin'
  ),
  sharechess('sharechess-maya_brown', 'Maya Brown', ARMANDO_HERNANDEZ_MARROQUIN_3, 'chesscom-maya'),
  sharechess('sharechess-maya_cold', 'Maya Cold', ARMANDO_HERNANDEZ_MARROQUIN_3, 'chesscom-maya'),
  sharechess('sharechess-maya_warm', 'Maya Warm', ARMANDO_HERNANDEZ_MARROQUIN_3, 'chesscom-maya'),
  sharechess('sharechess-mediaeval', 'Mediaeval', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-mediaeval_brown',
    'Mediaeval Brown',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-mediaeval'
  ),
  sharechess(
    'sharechess-mediaeval_green',
    'Mediaeval Green',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-mediaeval'
  ),
  sharechess(
    'sharechess-mediaeval_orange',
    'Mediaeval Orange',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-mediaeval'
  ),
  sharechess(
    'sharechess-merida_ink',
    'Merida Ink',
    ARMANDO_HERNANDEZ_MARROQUIN_2,
    'lichess-merida'
  ),
  sharechess('sharechess-millennia', 'Millennia', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-millennia_blue',
    'Millennia Blue',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-millennia'
  ),
  sharechess(
    'sharechess-millennia_green',
    'Millennia Green',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-millennia'
  ),
  sharechess(
    'sharechess-millennia_sand',
    'Millennia Sand',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-millennia'
  ),
  sharechess('sharechess-motif', 'Motif', ARMANDO_HERNANDEZ_MARROQUIN_3),
  sharechess(
    'sharechess-motif_green',
    'Motif Green',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-motif'
  ),
  sharechess(
    'sharechess-motif_maroon',
    'Motif Maroon',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-motif'
  ),
  sharechess(
    'sharechess-motif_purple',
    'Motif Purple',
    ARMANDO_HERNANDEZ_MARROQUIN_3,
    'sharechess-motif'
  ),
  sharechess('sharechess-oldstyle', 'Oldstyle', MONIKA_BERGER),
  sharechess('sharechess-oldstyle_bondi', 'Oldstyle Bondi', MONIKA_BERGER, 'sharechess-oldstyle'),
  sharechess('sharechess-oldstyle_brown', 'Oldstyle Brown', MONIKA_BERGER, 'sharechess-oldstyle'),
  sharechess('sharechess-oldstyle_gossip', 'Oldstyle Gossip', MONIKA_BERGER, 'sharechess-oldstyle'),
  withMirrors(sharechess('sharechess-pirat', 'Pirat', KLAUS_WOLF), [
    pychess('pychess-pirat', 'Pirat', PYCHESS)
  ]),
  sharechess('sharechess-pirat_maroon', 'Pirat Maroon', KLAUS_WOLF, 'sharechess-pirat'),
  sharechess('sharechess-pirat_peach', 'Pirat Peach', KLAUS_WOLF, 'sharechess-pirat'),
  sharechess('sharechess-pirat_sea', 'Pirat Sea', KLAUS_WOLF, 'sharechess-pirat'),
  sharechess('sharechess-pirouetti_border', 'Pirouetti Border', PIROUETTI_2),
  sharechess(
    'sharechess-pirouetti_border_coral',
    'Pirouetti Border Coral',
    SHARECHESS_CONTRIBUTORS,
    'sharechess-pirouetti_border'
  ),
  sharechess(
    'sharechess-pirouetti_border_grass',
    'Pirouetti Border Grass',
    SHARECHESS_CONTRIBUTORS,
    'sharechess-pirouetti_border'
  ),
  sharechess(
    'sharechess-pirouetti_border_winter',
    'Pirouetti Border Winter',
    SHARECHESS_CONTRIBUTORS,
    'sharechess-pirouetti_border'
  ),
  sharechess('sharechess-pirouetti_dream', 'Pirouetti Dream', PIROUETTI_2, 'lichess-pirouetti'),
  sharechess('sharechess-pirouetti_mint', 'Pirouetti Mint', PIROUETTI_2, 'lichess-pirouetti'),
  sharechess('sharechess-pirouetti_summer', 'Pirouetti Summer', PIROUETTI_2, 'lichess-pirouetti'),
  sharechess('sharechess-pixel_juicy', 'Pixel Juicy', THEREALQTPI_2, 'lichess-pixel'),
  sharechess('sharechess-pixel_neon', 'Pixel Neon', THEREALQTPI_2, 'lichess-pixel'),
  sharechess('sharechess-pixel_spring', 'Pixel Spring', THEREALQTPI_2, 'lichess-pixel'),
  sharechess('sharechess-qootee', 'Qootee', ZAPHROZ),
  sharechess('sharechess-qootee_grape', 'Qootee Grape', ZAPHROZ, 'sharechess-qootee'),
  sharechess('sharechess-qootee_pink', 'Qootee Pink', ZAPHROZ, 'sharechess-qootee'),
  sharechess('sharechess-qootee_summer', 'Qootee Summer', ZAPHROZ, 'sharechess-qootee'),
  sharechess('sharechess-regular_green', 'Regular Green', ALASTAIR_SCOTT, 'chesscom-modern'),
  sharechess('sharechess-regular_ink', 'Regular Ink', ALASTAIR_SCOTT, 'chesscom-modern'),
  sharechess('sharechess-regular_purple', 'Regular Purple', ALASTAIR_SCOTT, 'chesscom-modern'),
  sharechess(
    'sharechess-reillycraig_dixie',
    'Reillycraig Dixie',
    REILLY_CRAIG_2,
    'lichess-reillycraig'
  ),
  sharechess(
    'sharechess-reillycraig_lawn',
    'Reillycraig Lawn',
    REILLY_CRAIG_2,
    'lichess-reillycraig'
  ),
  sharechess(
    'sharechess-reillycraig_tamarind',
    'Reillycraig Tamarind',
    REILLY_CRAIG_2,
    'lichess-reillycraig'
  ),
  sharechess('sharechess-riohacha_cute', 'Riohacha Cute', THE_LILA_AUTHORS, 'lichess-riohacha'),
  sharechess('sharechess-riohacha_spring', 'Riohacha Spring', THE_LILA_AUTHORS, 'lichess-riohacha'),
  sharechess('sharechess-riohacha_winter', 'Riohacha Winter', THE_LILA_AUTHORS, 'lichess-riohacha'),
  sharechess('sharechess-saakyan', 'Saakyan', SERGEY_SAAKYAN),
  sharechess('sharechess-saakyan_blue', 'Saakyan Blue', SERGEY_SAAKYAN, 'sharechess-saakyan'),
  sharechess('sharechess-saakyan_coco', 'Saakyan Coco', SERGEY_SAAKYAN, 'sharechess-saakyan'),
  sharechess('sharechess-saakyan_grape', 'Saakyan Grape', SERGEY_SAAKYAN, 'sharechess-saakyan'),
  sharechess('sharechess-shapes_blue', 'Shapes Blue', FLUGSIO_2, 'shapes'),
  sharechess('sharechess-shapes_brown', 'Shapes Brown', FLUGSIO_2, 'shapes'),
  sharechess('sharechess-shapes_cute', 'Shapes Cute', FLUGSIO_2, 'shapes'),
  sharechess('sharechess-smart', 'Smart', CHRISTOPH_WIRTH),
  sharechess('sharechess-smart_apricot', 'Smart Apricot', CHRISTOPH_WIRTH, 'sharechess-smart'),
  sharechess('sharechess-smart_blue', 'Smart Blue', CHRISTOPH_WIRTH, 'sharechess-smart'),
  sharechess('sharechess-smart_cocoa', 'Smart Cocoa', CHRISTOPH_WIRTH, 'sharechess-smart'),
  sharechess('sharechess-spatial_blue', 'Spatial Blue', MAURIZIO_MONGE_2, 'spatial'),
  sharechess('sharechess-spatial_salmon', 'Spatial Salmon', MAURIZIO_MONGE_2, 'spatial'),
  sharechess('sharechess-spatial_summer', 'Spatial Summer', MAURIZIO_MONGE_2, 'spatial'),
  sharechess('sharechess-staunty_blue', 'Staunty Blue', SADSNAKE1, 'lichess-staunty'),
  sharechess('sharechess-staunty_lila', 'Staunty Lila', SADSNAKE1, 'lichess-staunty'),
  sharechess('sharechess-staunty_wood', 'Staunty Wood', SADSNAKE1, 'lichess-staunty'),
  withMirrors(sharechess('sharechess-symmetric', 'Symmetric', THE_LICHOBILE_AUTHORS), [
    pychess('pychess-alila', 'Alila', PYCHESS)
  ]),
  sharechess(
    'sharechess-symmetric_blue',
    'Symmetric Blue',
    THE_LICHOBILE_AUTHORS,
    'sharechess-symmetric'
  ),
  sharechess(
    'sharechess-symmetric_brown',
    'Symmetric Brown',
    THE_LICHOBILE_AUTHORS,
    'sharechess-symmetric'
  ),
  sharechess(
    'sharechess-symmetric_purple',
    'Symmetric Purple',
    THE_LICHOBILE_AUTHORS,
    'sharechess-symmetric'
  ),
  sharechess('sharechess-tatiana_calm', 'Tatiana Calm', SADSNAKE1, 'lichess-tatiana'),
  sharechess('sharechess-tatiana_sweet', 'Tatiana Sweet', SADSNAKE1, 'lichess-tatiana'),
  sharechess('sharechess-tatiana_wood', 'Tatiana Wood', SADSNAKE1, 'lichess-tatiana'),
  sharechess('sharechess-tfb', 'Tfb', KAISERZHARKHAN),
  sharechess('sharechess-tfb_brown', 'Tfb Brown', KAISERZHARKHAN, 'sharechess-tfb'),
  sharechess('sharechess-tfb_green', 'Tfb Green', KAISERZHARKHAN, 'sharechess-tfb'),
  sharechess('sharechess-tfb_purple', 'Tfb Purple', KAISERZHARKHAN, 'sharechess-tfb'),
  sharechess('sharechess-traveller', 'Traveller', ALAN_COWDEROY),
  sharechess('sharechess-traveller_blue', 'Traveller Blue', ALAN_COWDEROY, 'sharechess-traveller'),
  sharechess(
    'sharechess-traveller_brown',
    'Traveller Brown',
    ALAN_COWDEROY,
    'sharechess-traveller'
  ),
  sharechess(
    'sharechess-traveller_green',
    'Traveller Green',
    ALAN_COWDEROY,
    'sharechess-traveller'
  ),
  sharechess('sharechess-trendy', 'Trendy', BENJAMIN_KINARD),
  sharechess('sharechess-trendy_brown', 'Trendy Brown', BENJAMIN_KINARD, 'sharechess-trendy'),
  sharechess('sharechess-trendy_fresh', 'Trendy Fresh', BENJAMIN_KINARD, 'sharechess-trendy'),
  sharechess('sharechess-trendy_ink', 'Trendy Ink', BENJAMIN_KINARD, 'sharechess-trendy'),
  sharechess('sharechess-utrecht', 'Utrecht', HANS_BODLAENDER),
  sharechess(
    'sharechess-utrecht_crimson',
    'Utrecht Crimson',
    HANS_BODLAENDER,
    'sharechess-utrecht'
  ),
  sharechess('sharechess-utrecht_mirage', 'Utrecht Mirage', HANS_BODLAENDER, 'sharechess-utrecht'),
  sharechess('sharechess-utrecht_violet', 'Utrecht Violet', HANS_BODLAENDER, 'sharechess-utrecht'),
  sharechess('sharechess-vecon', 'Vecon', VECON),
  sharechess('sharechess-vecon_baltic', 'Vecon Baltic', VECON, 'sharechess-vecon'),
  sharechess('sharechess-vecon_cute', 'Vecon Cute', VECON, 'sharechess-vecon'),
  sharechess('sharechess-vecon_hemlock', 'Vecon Hemlock', VECON, 'sharechess-vecon'),
  sharechess('sharechess-wisdom', 'Wisdom', VLADIMIR_NIKOLIC),
  sharechess('sharechess-wisdom_blue', 'Wisdom Blue', VLADIMIR_NIKOLIC, 'sharechess-wisdom'),
  sharechess('sharechess-wisdom_brown', 'Wisdom Brown', VLADIMIR_NIKOLIC, 'sharechess-wisdom'),
  sharechess('sharechess-wisdom_grape', 'Wisdom Grape', VLADIMIR_NIKOLIC, 'sharechess-wisdom'),
  // pychess — 8 sets; its other art is mirrored by another source above.
  pychess('pychess-atopdown', 'Atopdown', PYCHESS),
  pychess('pychess-chessicons', 'Chessicons', PYCHESS),
  pychess('pychess-chessmonk', 'Chessmonk', PYCHESS),
  pychess('pychess-freestaunton', 'Freestaunton', PYCHESS),
  pychess('pychess-kilfiger', 'Kilfiger', PYCHESS),
  pychess('pychess-makruk', 'Makruk', PYCHESS),
  pychess('pychess-metaltops', 'Metaltops', PYCHESS),
  pychess('pychess-sittuyin', 'Sittuyin', PYCHESS),
  // chessboardjs — 4 sets; its Leipzig is a mirror of Lichess's.
  chessboardjs('jbkunst-chess24', 'Chess24', CHESS24_COM),
  chessboardjs('jbkunst-dilena', 'Dilena', DANIELA_DI_LENA),
  chessboardjs('jbkunst-metro', 'Metro', MICROSOFT_EDGE_TESTDRIVE_CHESS_DEMO),
  chessboardjs('jbkunst-symbol', 'Symbol', UNKNOWN),
  // kmar — 3 sets.
  kmar('kmar-livius', 'Livius', KMAR),
  kmar('kmar-meridian', 'Meridian', KMAR),
  kmar('kmar-meridian_shaded', 'Meridian Shaded', KMAR, 'kmar-meridian'),
  // ansuz — 1 set.
  ansuz('ansuz', 'Ansuz', COMMUNITY),
  // sahne — 1 set.
  sahne('sahne', 'Sahne', COMMUNITY_2)
];
