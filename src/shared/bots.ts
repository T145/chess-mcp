/**
 * The bot catalog shared by the server, the browser, and the CLI.
 *
 * A preset describes an engine and the relative strength levels it can be seated
 * at. Only Maia exposes a rating ladder; the other engines are seated at their
 * natural strength and their tier is stated in words. Nothing here touches the
 * file system, so the web app can render the picker from the same data the
 * server validates against.
 */
import type { Color } from './protocol.js';

export type BotEngineKind = 'onnx' | 'stockfish' | 'binary';

/** Platforms a variant can run on. Unsupported platforms map to the nearest. */
export type BotPlatform = 'win32' | 'darwin' | 'linux';

/** What the host can do, used to choose between same-platform variants. */
export interface BotCapabilities {
  readonly nvidia: boolean;
}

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
  | {
      readonly kind: 'movetime';
      /** Per-move ceiling used when the game has a clock. */
      readonly movetimeMs: number;
      /** Per-move budget when the game has no clock; defaults to the ceiling. */
      readonly untimedMs?: number;
    }
  /** Engines that only accept `go wtime/btime` (4ku); the clock is the budget. */
  | { readonly kind: 'clock'; readonly fallbackMs: number };

/**
 * The clock handed to an engine for its own time management. Values are the
 * time left at the instant the search starts, so an engine never budgets more
 * than the game has. `incrementMs` and `turn` are optional so older callers can
 * still pass a plain pair of clocks.
 */
export interface BotClockBudget {
  readonly whiteMs: number;
  readonly blackMs: number;
  /** Per-move increment; only sent when greater than zero. */
  readonly incrementMs?: number;
  /** Side to move, used to cap one move safely inside the clock. */
  readonly turn?: Color;
}

/**
 * UCI settings the host should derive instead of pinning. Stockfish documents
 * both: threads from the available processors and a hash size that grows with
 * the time control. Only engines that document these options opt in.
 */
export interface BotTuning {
  readonly threads?: boolean;
  readonly hash?: boolean;
}

/**
 * One way to run a preset on a platform. The installer downloads `assets` and
 * the launcher runs `executable` (cache-relative, or a PATH command when
 * `external`), applying `args`, `uciOptions`, and the search budget.
 */
export interface BotVariant {
  readonly platforms: readonly BotPlatform[];
  /** Prefer this variant only when an NVIDIA GPU is present. */
  readonly requiresNvidia?: boolean;
  readonly executable: string;
  /** The executable is a system command on PATH rather than a cached file. */
  readonly external?: boolean;
  /** Extra argv; `{cache}` is replaced by the bot cache directory. */
  readonly args?: readonly string[];
  /**
   * Candidate backend names, preferred first. The launcher asks the binary which
   * backends it actually reports and appends the first match.
   */
  readonly backends?: readonly string[];
  readonly uciOptions?: Readonly<Record<string, string>>;
  readonly search: BotSearchBudget;
  readonly assets: readonly BotAsset[];
}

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
  /** Host-derived UCI settings (see {@link BotTuning}). */
  readonly tuning?: BotTuning;
  /** Model variant for ONNX presets, e.g. "79m". */
  readonly model?: string;
  /**
   * Platforms a legacy preset runs on. Omitted means every platform; the
   * variant-aware installer and launcher use this when `variants` is absent.
   */
  readonly platforms?: readonly BotPlatform[];
  /**
   * Platform-specific run configurations. When present the installer and
   * launcher use only the matching variant; otherwise the fields above are used.
   */
  readonly variants?: readonly BotVariant[];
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

const FOURKU_WINDOWS: BotAsset = {
  file: '4ku.exe',
  url: 'https://github.com/kz04px/4ku/releases/download/v5.1/4ku-5.1-popcnt.exe',
  bytes: 3_105_187,
  sha256: '4787aa6bc91271fcc7a8077a9bcf6e61b0103290e2c396a091aeee79784dbb66'
};

const FOURKU_LINUX: BotAsset = {
  file: '4ku-5.1-popcnt',
  url: 'https://github.com/kz04px/4ku/releases/download/v5.1/4ku-5.1-popcnt',
  bytes: 10_952_384,
  sha256: 'ef284cdf5bf69bc540053e109282d426a0192d77ac037e3ea99d7b6a275bef30'
};

const FOURKU_SEARCH: BotSearchBudget = { kind: 'clock', fallbackMs: 3_000 };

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
  search: FOURKU_SEARCH,
  bookPlies: 6,
  assets: [],
  variants: [
    {
      platforms: ['win32'],
      executable: FOURKU_WINDOWS.file,
      assets: [FOURKU_WINDOWS],
      search: FOURKU_SEARCH
    },
    {
      platforms: ['linux'],
      executable: FOURKU_LINUX.file,
      assets: [FOURKU_LINUX],
      search: FOURKU_SEARCH
    }
  ]
};

const KOIVISTO_WINDOWS: BotAsset = {
  file: 'koivisto.exe',
  url: 'https://github.com/Luecx/Koivisto/releases/download/v9.0/Koivisto_9.0-windows-avx2-pgo.exe',
  bytes: 15_685_147,
  sha256: '9fcea126ed7dc882718bd22804d6c1227377009cd24fb983a1694a6d625e443e'
};

const KOIVISTO_LINUX: BotAsset = {
  file: 'Koivisto_9.0-linux-avx2-pgo',
  url: 'https://github.com/Luecx/Koivisto/releases/download/v9.0/Koivisto_9.0-linux-avx2-pgo',
  bytes: 17_880_248,
  sha256: '1c28f937c0dae37e7f3834f8d0ce318d77da33bf2d392b23597c4b4b67e99b36'
};

const KOIVISTO_OPTIONS: Readonly<Record<string, string>> = { Threads: '1', Hash: '16' };
/**
 * Engines with real time management get a per-move ceiling and the game clock.
 * Two seconds keeps bot-vs-bot games watchable while letting 10-minute games
 * use far more of the clock than the old fixed 500 ms (which a depth-14 search
 * never exhausted).
 */
const UCI_TIME_CAP_MS = 2_000;
/** Untimed games and CLI matches keep the old snappy 500 ms budget. */
const UCI_UNTIMED_MS = 500;
/**
 * The budget every engine that manages a clock itself uses: Koivisto,
 * Stockfish, and the pinned NNUE engines below. It is one constant because the
 * rationale is the same for all of them.
 */
const TIME_MANAGED_SEARCH: BotSearchBudget = {
  kind: 'movetime',
  movetimeMs: UCI_TIME_CAP_MS,
  untimedMs: UCI_UNTIMED_MS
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
  search: TIME_MANAGED_SEARCH,
  bookPlies: 8,
  // Koivisto documents Hash, Threads, and SyzygyPath; the first two are sized
  // from the host and time control like Stockfish's documented values.
  tuning: { threads: true, hash: true },
  assets: [],
  variants: [
    {
      platforms: ['win32'],
      executable: KOIVISTO_WINDOWS.file,
      uciOptions: KOIVISTO_OPTIONS,
      assets: [KOIVISTO_WINDOWS],
      search: TIME_MANAGED_SEARCH
    },
    {
      platforms: ['linux'],
      executable: KOIVISTO_LINUX.file,
      uciOptions: KOIVISTO_OPTIONS,
      assets: [KOIVISTO_LINUX],
      search: TIME_MANAGED_SEARCH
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
  // Move Overhead is raised from the default of 10 ms: Stockfish documents a
  // larger value for systems that are not dedicated engine hardware, and this
  // server shares the CPU with a second bot seat and the review engine.
  uciOptions: { 'Move Overhead': '50' },
  tuning: { threads: true, hash: true },
  search: TIME_MANAGED_SEARCH,
  bookPlies: 8,
  assets: []
};

/**
 * Full-strength Leela: the current top BT4 network plus the platform's best
 * available build. Windows prefers CUDA when an NVIDIA GPU is present and falls
 * back to the Intel DNNL CPU build; macOS uses the official universal binary and
 * picks Metal when the build reports it; Linux uses an `lc0` already on PATH.
 */
const LC0_NETWORK: BotAsset = {
  file: 'BT4-1024x15x32h-swa-6147500-policytune-332.pb.gz',
  url: 'https://storage.lczero.org/files/networks-contrib/BT4-1024x15x32h-swa-6147500-policytune-332.pb.gz',
  bytes: 382_645_315,
  sha256: 'e6ada9d6c4a769bfab3aa0848d82caeb809aa45f83e6c605fc58a31d21bdd618'
};

const LC0_CUDA: BotAsset = {
  file: 'lc0-v0.32.1-windows-gpu-nvidia-cuda12.zip',
  url: 'https://github.com/LeelaChessZero/lc0/releases/download/v0.32.1/lc0-v0.32.1-windows-gpu-nvidia-cuda12.zip',
  bytes: 581_970_338,
  sha256: '8d0ce17676eb15e303bea9e790742d31c94ce5d24107f6187adc58e820f6d2f7',
  extract: 'zip'
};

const LC0_CPU: BotAsset = {
  file: 'lc0-v0.32.1-windows-cpu-dnnl.zip',
  url: 'https://github.com/LeelaChessZero/lc0/releases/download/v0.32.1/lc0-v0.32.1-windows-cpu-dnnl.zip',
  bytes: 24_001_097,
  sha256: 'b9cfcfbd3dabffbfd452f6e8e087c22273721bef48eba19640b6d92006c142f5',
  extract: 'zip'
};

/**
 * The last stable macOS build: v0.32.1 shipped no macOS asset, while v0.32.0
 * published a universal (Intel + Apple Silicon) binary.
 */
const LC0_MACOS: BotAsset = {
  file: 'lc0-v0.32.0-macos_12.6.1',
  url: 'https://github.com/LeelaChessZero/lc0/releases/download/v0.32.0/lc0-v0.32.0-macos_12.6.1',
  bytes: 5_042_416,
  sha256: '2d276ad784fc0a9a00dc6e0a71d0340fb8805acf27a1874c769f3d8e7c60c81e'
};

const LC0_WEIGHTS = `--weights={cache}/${LC0_NETWORK.file}`;
const LC0_SEARCH: BotSearchBudget = { kind: 'movetime', movetimeMs: 5_000 };

const LC0: BotPreset = {
  id: 'lc0',
  name: 'Leela Chess Zero',
  kind: 'binary',
  style:
    'AlphaZero-style: a neural-net policy and value guide Monte Carlo tree search, ' +
    'for a strategic, human-free style',
  ratingNote:
    'Full strength: the BT4 policytune network with 5-second searches. Windows uses ' +
    'CUDA on NVIDIA GPUs (Intel DNNL CPU otherwise), macOS prefers Metal, and Linux ' +
    'runs the lc0 already on PATH.',
  license: 'GPL-3.0',
  source: 'https://github.com/LeelaChessZero/lc0',
  ratings: [],
  defaultRating: 0,
  search: LC0_SEARCH,
  bookPlies: 8,
  assets: [],
  variants: [
    {
      platforms: ['win32'],
      requiresNvidia: true,
      executable: 'lc0-v0.32.1-windows-gpu-nvidia-cuda12/lc0.exe',
      args: ['--backend=cuda', LC0_WEIGHTS],
      uciOptions: { Threads: '2', NNCacheSize: '200000' },
      search: LC0_SEARCH,
      assets: [LC0_CUDA, LC0_NETWORK]
    },
    {
      platforms: ['win32'],
      executable: 'lc0-v0.32.1-windows-cpu-dnnl/lc0.exe',
      args: ['--backend=blas', LC0_WEIGHTS],
      uciOptions: { Threads: '4', NNCacheSize: '50000' },
      search: LC0_SEARCH,
      assets: [LC0_CPU, LC0_NETWORK]
    },
    {
      platforms: ['darwin'],
      executable: LC0_MACOS.file,
      backends: ['metal', 'blas', 'eigen'],
      args: [LC0_WEIGHTS],
      uciOptions: { Threads: '2', NNCacheSize: '200000' },
      search: LC0_SEARCH,
      assets: [LC0_MACOS, LC0_NETWORK]
    },
    {
      platforms: ['linux'],
      executable: 'lc0',
      external: true,
      backends: ['cuda', 'hip', 'metal', 'onednn', 'dnnl', 'blas', 'eigen'],
      args: [LC0_WEIGHTS],
      uciOptions: { Threads: '2', NNCacheSize: '200000' },
      search: LC0_SEARCH,
      assets: [LC0_NETWORK]
    }
  ]
};

/**
 * Four pinned NNUE engines from the top of the CCRL/SPCC lists. Each upstream
 * release embeds its network in the binary, so there is no separate model file
 * to fetch. Windows and Linux get the AVX2 (x86-64-v3) build, the same target
 * the Koivisto builds use; the macOS builds these projects publish are built
 * for Apple Silicon, which is what the catalog can describe without asking the
 * host for its CPU features.
 */
const RECKLESS_WINDOWS: BotAsset = {
  file: 'reckless-windows-avx2.exe',
  url: 'https://github.com/codedeliveryservice/Reckless/releases/download/v0.9.0/reckless-windows-avx2.exe',
  bytes: 64_664_576,
  sha256: 'b74ead5648cfa7a7a9f51d04566cf00f56dcf90dacd1252990906223bf1891b8'
};

const RECKLESS_LINUX: BotAsset = {
  file: 'reckless-linux-avx2',
  url: 'https://github.com/codedeliveryservice/Reckless/releases/download/v0.9.0/reckless-linux-avx2',
  bytes: 65_004_440,
  sha256: '09ba1634faaffec55d237a7efecfb27d5152f6f1400f24dd63af9bde00a054f6'
};

const RECKLESS_MACOS: BotAsset = {
  file: 'reckless-macos',
  url: 'https://github.com/codedeliveryservice/Reckless/releases/download/v0.9.0/reckless-macos',
  bytes: 65_329_264,
  sha256: 'b50eeea3519e7da0e583a255d9d9f86096c513384818e7f01b983c14026a6a0b'
};

const RECKLESS: BotPreset = {
  id: 'reckless',
  name: 'Reckless 0.9.0',
  kind: 'binary',
  style: 'Fast and forcing: a top-tier Rust NNUE that plays for the initiative',
  ratingNote: 'Superhuman: SPCC 3833 and CCRL Blitz 3767, #2 on both lists',
  license: 'AGPL-3.0',
  source: 'https://github.com/codedeliveryservice/Reckless',
  ratings: [],
  defaultRating: 0,
  search: TIME_MANAGED_SEARCH,
  bookPlies: 8,
  // Reckless documents Hash, Threads, MultiPV, and SyzygyPath; the first two
  // are sized from the host and time control like Stockfish's values.
  tuning: { threads: true, hash: true },
  assets: [],
  variants: [
    {
      platforms: ['win32'],
      executable: RECKLESS_WINDOWS.file,
      assets: [RECKLESS_WINDOWS],
      search: TIME_MANAGED_SEARCH
    },
    {
      platforms: ['linux'],
      executable: RECKLESS_LINUX.file,
      assets: [RECKLESS_LINUX],
      search: TIME_MANAGED_SEARCH
    },
    {
      platforms: ['darwin'],
      executable: RECKLESS_MACOS.file,
      assets: [RECKLESS_MACOS],
      search: TIME_MANAGED_SEARCH
    }
  ]
};

const PLENTYCHESS_WINDOWS: BotAsset = {
  file: 'PlentyChess-8.0.0-windows-avx2.exe',
  url: 'https://github.com/Yoshie2000/PlentyChess/releases/download/b-v8.0.0/PlentyChess-8.0.0-windows-avx2.exe',
  bytes: 53_943_296,
  sha256: '64a3b305da9c17eab8d628f699d41149e0013ffd6d4cc10cceb5808d98a292e2'
};

const PLENTYCHESS_LINUX: BotAsset = {
  file: 'PlentyChess-8.0.0-linux-avx2',
  url: 'https://github.com/Yoshie2000/PlentyChess/releases/download/b-v8.0.0/PlentyChess-8.0.0-linux-avx2',
  bytes: 53_608_928,
  sha256: 'bd3e811ee696cb602d716c48601b3298dd1944624d71ed6f1e1db86c0f0980ee'
};

/** PlentyChess publishes a single macOS build, and it is the ARM (NEON) one. */
const PLENTYCHESS_MACOS: BotAsset = {
  file: 'PlentyChess-8.0.0-macos-neon',
  url: 'https://github.com/Yoshie2000/PlentyChess/releases/download/b-v8.0.0/PlentyChess-8.0.0-macos-neon',
  bytes: 53_909_160,
  sha256: '50c626206b8cff74c11c830bf583560abb96f9ea6b3f0a3c490f98dc46770b21'
};

const PLENTYCHESS: BotPreset = {
  id: 'plentychess',
  name: 'PlentyChess 8.0.0',
  kind: 'binary',
  style: 'Threat-aware NNUE: deep positional play with very few weaknesses',
  ratingNote: 'Superhuman: top three on SPCC (~3789) and CCRL 40/15 (~3642)',
  license: 'GPL-3.0',
  source: 'https://github.com/Yoshie2000/PlentyChess',
  ratings: [],
  defaultRating: 0,
  search: TIME_MANAGED_SEARCH,
  bookPlies: 8,
  // PlentyChess documents Hash, Threads, MultiPV, and SyzygyPath.
  tuning: { threads: true, hash: true },
  assets: [],
  variants: [
    {
      platforms: ['win32'],
      executable: PLENTYCHESS_WINDOWS.file,
      assets: [PLENTYCHESS_WINDOWS],
      search: TIME_MANAGED_SEARCH
    },
    {
      platforms: ['linux'],
      executable: PLENTYCHESS_LINUX.file,
      assets: [PLENTYCHESS_LINUX],
      search: TIME_MANAGED_SEARCH
    },
    {
      platforms: ['darwin'],
      executable: PLENTYCHESS_MACOS.file,
      assets: [PLENTYCHESS_MACOS],
      search: TIME_MANAGED_SEARCH
    }
  ]
};

const PAWNOCCHIO_WINDOWS: BotAsset = {
  file: 'pawnocchio-2.0.1-windows-x86_64_v3.exe',
  url: 'https://github.com/JonathanHallstrom/pawnocchio/releases/download/v2.0.1/pawnocchio-2.0.1-windows-x86_64_v3.exe',
  bytes: 70_415_872,
  sha256: 'b43061a1fce6ae8eb83ddda3d16e19019aa4d76ade90a28cfb3120207a5a2187'
};

/** `x86_64_v3` is the AVX2 build; the plain `x86_64` one targets baseline CPUs. */
const PAWNOCCHIO_LINUX: BotAsset = {
  file: 'pawnocchio-2.0.1-linux-x86_64_v3',
  url: 'https://github.com/JonathanHallstrom/pawnocchio/releases/download/v2.0.1/pawnocchio-2.0.1-linux-x86_64_v3',
  bytes: 70_186_576,
  sha256: '4c8b88c2d1f8140b738a3dbbfe65837dbe8c5ff0357f89b54031e003fa4b8fcd'
};

const PAWNOCCHIO_MACOS: BotAsset = {
  file: 'pawnocchio-2.0.1-macos-aarch64-apple_m1',
  url: 'https://github.com/JonathanHallstrom/pawnocchio/releases/download/v2.0.1/pawnocchio-2.0.1-macos-aarch64-apple_m1',
  bytes: 70_109_848,
  sha256: '712e3c97af34cd0aecf57bdad31c88310391fb5421eb496d0004ec7239e4d865'
};

const PAWNOCCHIO: BotPreset = {
  id: 'pawnocchio',
  name: 'pawnocchio 2.0.1',
  kind: 'binary',
  style: 'Concrete and tactical: a Zig NNUE engine that calculates forcing lines',
  ratingNote: 'Superhuman: CCRL 40/15 3615 (#4) and CCRL Blitz 3752 (#5)',
  license: 'GPL-3.0',
  source: 'https://github.com/JonathanHallstrom/pawnocchio',
  ratings: [],
  defaultRating: 0,
  search: TIME_MANAGED_SEARCH,
  bookPlies: 8,
  // pawnocchio documents Hash, Threads, "Move Overhead", and SyzygyPath.
  tuning: { threads: true, hash: true },
  assets: [],
  variants: [
    {
      platforms: ['win32'],
      executable: PAWNOCCHIO_WINDOWS.file,
      assets: [PAWNOCCHIO_WINDOWS],
      search: TIME_MANAGED_SEARCH
    },
    {
      platforms: ['linux'],
      executable: PAWNOCCHIO_LINUX.file,
      assets: [PAWNOCCHIO_LINUX],
      search: TIME_MANAGED_SEARCH
    },
    {
      platforms: ['darwin'],
      executable: PAWNOCCHIO_MACOS.file,
      assets: [PAWNOCCHIO_MACOS],
      search: TIME_MANAGED_SEARCH
    }
  ]
};

/**
 * Integral ships Windows executables only: every release (v1 through v8) has
 * `.exe` assets and nothing else, so the preset is offered on Windows alone.
 * Its repository declares no license file, which the note states instead of
 * guessing one.
 */
const INTEGRAL_WINDOWS: BotAsset = {
  file: 'integral_avx2.exe',
  url: 'https://github.com/aronpetko/integral/releases/download/v8/integral_avx2.exe',
  bytes: 64_962_406,
  sha256: 'a3830c6d159d90e45217306ac7c752f6d89a8f59d5b616b23070b72a15fe1894'
};

const INTEGRAL: BotPreset = {
  id: 'integral',
  name: 'Integral 8',
  kind: 'binary',
  style: 'Deep NNUE search: scales with threads and keeps the pressure on',
  ratingNote: 'Superhuman: CCRL 40/15 3637 (#9) with 4 CPUs',
  license: 'No license file (source available)',
  source: 'https://github.com/aronpetko/integral',
  ratings: [],
  defaultRating: 0,
  search: TIME_MANAGED_SEARCH,
  bookPlies: 8,
  // Integral documents Hash, Threads, MultiPV, MoveOverhead, and SyzygyPath.
  tuning: { threads: true, hash: true },
  assets: [],
  variants: [
    {
      platforms: ['win32'],
      executable: INTEGRAL_WINDOWS.file,
      assets: [INTEGRAL_WINDOWS],
      search: TIME_MANAGED_SEARCH
    }
  ]
};

export const BOT_PRESETS: readonly BotPreset[] = [
  MAIA3,
  FOURKU,
  KOIVISTO,
  STOCKFISH,
  LC0,
  RECKLESS,
  PLENTYCHESS,
  PAWNOCCHIO,
  INTEGRAL
];

/** Preselected in the picker: the human-like engine with the widest ladder. */
export const DEFAULT_BOT_PRESET: BotPreset = MAIA3;

/** The clock a bot is playing with, when the game is timed. */
export interface BotClockBudget {
  readonly whiteMs: number;
  readonly blackMs: number;
}

/**
 * Time left for the side to move. When the caller cannot say whose turn it is,
 * the smaller clock is used so the resulting move stays safe for either side.
 */
function remainingFor(clock: Readonly<BotClockBudget>): number {
  if (clock.turn === 'white') return clock.whiteMs;
  if (clock.turn === 'black') return clock.blackMs;
  return Math.min(clock.whiteMs, clock.blackMs);
}

/** Leave this much of the bank for process and move-application overhead. */
const CLOCK_OVERHEAD_MS = 100;

/** `go` tokens that let an engine manage the game clock itself. */
function clockTokens(clock: Readonly<BotClockBudget>): string[] {
  const tokens = [
    'wtime',
    String(Math.max(1, Math.floor(clock.whiteMs))),
    'btime',
    String(Math.max(1, Math.floor(clock.blackMs)))
  ];
  const increment = Math.max(0, Math.floor(clock.incrementMs ?? 0));
  if (increment > 0) {
    tokens.push('winc', String(increment), 'binc', String(increment));
  }
  return tokens;
}

/**
 * Never let one move spend the whole bank, even if an engine ignores its own
 * time manager: a ceiling of the preset's cap, the remaining clock minus the
 * overhead, or both.
 */
function cappedMoveTime(requested: number, clock: Readonly<BotClockBudget>): number {
  const safe = Math.max(1, remainingFor(clock) - CLOCK_OVERHEAD_MS);
  return Math.max(1, Math.min(requested, safe));
}

/**
 * The tokens after `go` for one move. 4ku only understands `wtime`/`btime`, so
 * its budget is the real clock (or a fixed fallback in bot-vs-bot matches).
 * Engines with real time management receive the clock, the increment, and a
 * per-move ceiling, so they use more of a slow game's time without risking a
 * flag in bullet.
 */
export function goTokens(
  search: Readonly<BotSearchBudget>,
  clock?: Readonly<BotClockBudget> | null
): string[] {
  if (search.kind === 'depth') {
    return ['depth', String(search.depth), 'movetime', String(search.movetimeMs)];
  }
  if (search.kind === 'nodes') return ['nodes', String(search.nodes)];
  if (search.kind === 'movetime') {
    if (!clock) return ['movetime', String(search.untimedMs ?? search.movetimeMs)];
    return [...clockTokens(clock), 'movetime', String(cappedMoveTime(search.movetimeMs, clock))];
  }

  const white = Math.max(200, Math.floor(clock?.whiteMs ?? search.fallbackMs));
  const black = Math.max(200, Math.floor(clock?.blackMs ?? search.fallbackMs));
  return ['wtime', String(white), 'btime', String(black)];
}

export function findBotPreset(id: string): BotPreset | null {
  return BOT_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** A legacy preset's single run configuration, expressed as a variant. */
function legacyVariant(preset: Readonly<BotPreset>): BotVariant {
  return {
    platforms: ['win32', 'darwin', 'linux'],
    executable: preset.executable ?? '',
    ...(preset.args ? { args: preset.args } : {}),
    ...(preset.uciOptions ? { uciOptions: preset.uciOptions } : {}),
    search: preset.search,
    assets: preset.assets
  };
}

/** Every variant that can run on `platform`, in catalog order. */
export function variantsFor(
  preset: Readonly<BotPreset>,
  platform: BotPlatform
): BotVariant[] {
  if (preset.variants) {
    return preset.variants.filter((variant) => variant.platforms.includes(platform));
  }
  if (preset.platforms && !preset.platforms.includes(platform)) return [];
  return [legacyVariant(preset)];
}

/**
 * Pick the best available variant for a host: a matching NVIDIA variant wins,
 * otherwise the first variant with no special requirement.
 */
export function selectBotVariant(
  preset: Readonly<BotPreset>,
  platform: BotPlatform,
  capabilities: Readonly<BotCapabilities>
): BotVariant | null {
  const candidates = variantsFor(preset, platform);
  return (
    candidates.find((variant) => variant.requiresNvidia && capabilities.nvidia) ??
    candidates.find((variant) => !variant.requiresNvidia) ??
    null
  );
}

/** The search budget the selected variant uses on this host. */
export function searchFor(
  preset: Readonly<BotPreset>,
  platform: BotPlatform,
  capabilities: Readonly<BotCapabilities>
): BotSearchBudget {
  return selectBotVariant(preset, platform, capabilities)?.search ?? preset.search;
}

/** True when the catalog has any build for this platform. */
export function isPresetSupported(
  preset: Readonly<BotPreset>,
  platform: BotPlatform
): boolean {
  return variantsFor(preset, platform).length > 0;
}

/**
 * Variants to install and try, best first: the preferred one, then every
 * fallback that has no special requirement (the CPU build behind CUDA, BLAS
 * behind Metal, and so on). Duplicates are removed.
 */
export function usableVariantsFor(
  preset: Readonly<BotPreset>,
  platform: BotPlatform,
  capabilities: Readonly<BotCapabilities>
): BotVariant[] {
  const preferred = selectBotVariant(preset, platform, capabilities);
  if (!preferred) return [];
  const result = [preferred];
  for (const variant of variantsFor(preset, platform)) {
    if (!variant.requiresNvidia && !result.includes(variant)) result.push(variant);
  }
  return result;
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

