/**
 * The bot catalog shared by the server, the browser, and the CLI.
 *
 * A preset describes an engine and the relative strength levels it can be seated
 * at. Only Maia exposes a rating ladder; the other engines are seated at their
 * natural strength and their tier is stated in words. Nothing here touches the
 * file system, so the web app can render the picker from the same data the
 * server validates against.
 */

export type BotEngineKind = 'onnx' | 'stockfish' | 'binary';

/** A pinned download, verified by size and SHA-256 before use. */
export interface BotAsset {
  readonly file: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
  /** Extract this archive into the cache directory, then delete it. */
  readonly extract?: 'zip';
}

/** How much of a search one move gets. */
export type BotSearchBudget =
  | { readonly kind: 'depth'; readonly depth: number; readonly movetimeMs: number }
  | { readonly kind: 'nodes'; readonly nodes: number }
  | { readonly kind: 'movetime'; readonly movetimeMs: number }
  /** Engines that only accept `go wtime/btime` (4ku); the clock is the budget. */
  | { readonly kind: 'clock'; readonly fallbackMs: number };

export interface BotPreset {
  readonly id: string;
  readonly name: string;
  readonly kind: BotEngineKind;
  /** One line on how it plays, shown in the picker. */
  readonly style: string;
  /**
   * Provenance for the strength claim. Ratings are relative: Maia's are the
   * human bands it was trained on, and the engines only carry a tier.
   */
  readonly ratingNote: string;
  readonly license: string;
  readonly source: string;
  /** Selectable relative ratings, ascending. Empty for engines with no ladder. */
  readonly ratings: readonly number[];
  /** Rating used when a caller does not choose one. */
  readonly defaultRating: number;
  readonly search: BotSearchBudget;
  /** Plies this bot may answer from the app's opening book. */
  readonly bookPlies: number;
  readonly assets: readonly BotAsset[];
  /** Executable relative to the bot cache, for binary engines. */
  readonly executable?: string;
  /** Extra argv; `{cache}` is replaced by the bot cache directory. */
  readonly args?: readonly string[];
  readonly uciOptions?: Readonly<Record<string, string>>;
  /** Model variant for ONNX presets, e.g. "79m". */
  readonly model?: string;
}

/** The Maia-3 ladder, matching the levels the Maia site offers. */
export const MAIA3_RATINGS: readonly number[] = [
  600, 800, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2200, 2400, 2600
];

const MAIA_NOTE =
  'Relative strength only: Maia-3 is trained to play like people near this rating. ' +
  'It is not an official Elo and it does not measure your rating.';

/**
 * The 79M ONNX export of Maia-3. It is a format conversion of the official
 * AGPL-3.0 checkpoint, produced by the `maia3-js` project and pinned here by
 * size and digest so every install runs the same bytes.
 */
const MAIA3_ASSET: BotAsset = {
  file: 'maia3_79m.onnx',
  url: 'https://huggingface.co/cemoss17/maia3-onnx/resolve/main/maia3_79m.onnx',
  bytes: 313_330_925,
  sha256: '49396a696aca6c7be1e691b0ccf4f878adeb3b97c57084c01527c529c3077a35'
};

const MAIA3: BotPreset = {
  id: 'maia3',
  name: 'Maia-3',
  kind: 'onnx',
  style: 'Human-like: predicts the move a player at this level would play, mistakes included',
  ratingNote: MAIA_NOTE,
  license: 'AGPL-3.0',
  source: 'https://github.com/CSSLab/maia3',
  ratings: MAIA3_RATINGS,
  defaultRating: 1500,
  // Maia runs one forward pass per move instead of searching, so the budget
  // only bounds how long the driver waits for the answer.
  search: { kind: 'nodes', nodes: 1 },
  bookPlies: 0,
  assets: [MAIA3_ASSET],
  model: '79m'
};

const FOURKU: BotPreset = {
  id: '4ku',
  name: '4ku 5.1',
  kind: 'binary',
  style: 'Minimalist: a 4 KB engine that plays direct, material-first chess',
  ratingNote: 'Intermediate engine; no official rating list entry',
  license: 'MIT',
  source: 'https://github.com/kz04px/4ku',
  ratings: [],
  defaultRating: 0,
  executable: '4ku.exe',
  search: { kind: 'clock', fallbackMs: 3_000 },
  bookPlies: 6,
  assets: [
    {
      file: '4ku.exe',
      url: 'https://github.com/kz04px/4ku/releases/download/v5.1/4ku-5.1-popcnt.exe',
      bytes: 3_105_187,
      sha256: '4787aa6bc91271fcc7a8077a9bcf6e61b0103290e2c396a091aeee79784dbb66'
    }
  ]
};

const KOIVISTO: BotPreset = {
  id: 'koivisto',
  name: 'Koivisto 9.0',
  kind: 'binary',
  style: 'Sharp and tactical: punishes loose moves',
  ratingNote: 'Superhuman: top tier of the CCRL lists (~3400+)',
  license: 'GPL-3.0',
  source: 'https://github.com/Luecx/Koivisto',
  ratings: [],
  defaultRating: 0,
  executable: 'koivisto.exe',
  uciOptions: { Threads: '1', Hash: '16' },
  search: { kind: 'depth', depth: 14, movetimeMs: 500 },
  bookPlies: 8,
  assets: [
    {
      file: 'koivisto.exe',
      url: 'https://github.com/Luecx/Koivisto/releases/download/v9.0/Koivisto_9.0-windows-avx2-pgo.exe',
      bytes: 15_685_147,
      sha256: '9fcea126ed7dc882718bd22804d6c1227377009cd24fb983a1694a6d625e443e'
    }
  ]
};

const STOCKFISH: BotPreset = {
  id: 'stockfish',
  name: 'Stockfish 19',
  kind: 'stockfish',
  style: 'Universal and precise: the reference engine',
  ratingNote: 'Superhuman: top tier of the CCRL lists (~3600+)',
  license: 'GPL-3.0',
  source: 'https://github.com/official-stockfish/Stockfish',
  ratings: [],
  defaultRating: 0,
  uciOptions: { Threads: '1', Hash: '16' },
  search: { kind: 'depth', depth: 14, movetimeMs: 500 },
  bookPlies: 8,
  assets: []
};

/**
 * Leela Chess Zero's Windows CPU build (OpenBLAS). The release archive ships a
 * small 15×192 SE network, so a seat needs only one pinned asset; a GPU build
 * would be much stronger but is not portable enough to pin for every user.
 */
const LC0: BotPreset = {
  id: 'lc0',
  name: 'Leela Chess Zero 0.32.1',
  kind: 'binary',
  style: 'AlphaZero-style: a neural network guides Monte Carlo tree search, with a strategic, human-free style',
  ratingNote:
    'AlphaZero-style MCTS on CPU: the bundled small net gets roughly 600 visits per move, ' +
    'so it is a strategic sparring partner rather than full GPU strength',
  license: 'GPL-3.0',
  source: 'https://github.com/LeelaChessZero/lc0',
  ratings: [],
  defaultRating: 0,
  executable: 'lc0-v0.32.1-windows-cpu-openblas/lc0.exe',
  args: [
    '--backend=blas',
    '--weights={cache}/lc0-v0.32.1-windows-cpu-openblas/791556.pb.gz'
  ],
  uciOptions: { Threads: '2', NNCacheSize: '200000' },
  search: { kind: 'movetime', movetimeMs: 2_000 },
  bookPlies: 8,
  assets: [
    {
      file: 'lc0-v0.32.1-windows-cpu-openblas.zip',
      url: 'https://github.com/LeelaChessZero/lc0/releases/download/v0.32.1/lc0-v0.32.1-windows-cpu-openblas.zip',
      bytes: 23_818_982,
      sha256: 'b2caa8443f0e0cb15cf76c335c53985f2973cd6438e77d3e2366cd21d2effa38',
      extract: 'zip'
    }
  ]
};

export const BOT_PRESETS: readonly BotPreset[] = [MAIA3, FOURKU, KOIVISTO, STOCKFISH, LC0];

/** Preselected in the picker: the human-like engine with the widest ladder. */
export const DEFAULT_BOT_PRESET: BotPreset = MAIA3;

/** The clock a bot is playing with, when the game is timed. */
export interface BotClockBudget {
  readonly whiteMs: number;
  readonly blackMs: number;
}

/**
 * The tokens after `go` for one move. 4ku only understands `wtime`/`btime`, so
 * its budget is the real clock (or a fixed fallback in bot-vs-bot matches).
 */
export function goTokens(
  search: Readonly<BotSearchBudget>,
  clock?: BotClockBudget | null
): string[] {
  if (search.kind === 'depth') {
    return ['depth', String(search.depth), 'movetime', String(search.movetimeMs)];
  }
  if (search.kind === 'nodes') return ['nodes', String(search.nodes)];
  if (search.kind === 'movetime') return ['movetime', String(search.movetimeMs)];

  const white = Math.max(200, Math.floor(clock?.whiteMs ?? search.fallbackMs));
  const black = Math.max(200, Math.floor(clock?.blackMs ?? search.fallbackMs));
  return ['wtime', String(white), 'btime', String(black)];
}

export function findBotPreset(id: string): BotPreset | null {
  return BOT_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Display name for a seat, e.g. "Maia-3 1600" or "4ku 5.1". */
export function botDisplayName(preset: Readonly<BotPreset>, rating: number): string {
  return preset.ratings.length === 0 ? preset.name : `${preset.name} ${rating}`;
}

/**
 * Resolve a requested rating. Presets with a ladder accept only ladder levels,
 * so a seat can never claim a strength the model was not trained for.
 */
export function resolveBotRating(
  preset: Readonly<BotPreset>,
  rating: number | null | undefined
): number {
  if (preset.ratings.length === 0) return preset.defaultRating;
  if (rating === null || rating === undefined) return preset.defaultRating;
  if (!preset.ratings.includes(rating)) {
    throw new Error(`${preset.name} only supports these ratings: ${preset.ratings.join(', ')}.`);
  }
  return rating;
}

