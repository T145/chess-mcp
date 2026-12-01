/**
 * Bot-vs-bot matches, played in-process with chess.js.
 *
 * No server, no clock: two engines (or two Maia ratings) and a board. Colours
 * alternate and each side has its own seed, so a ladder test is reproducible.
 */
import path from 'node:path';
import { parseArgs } from 'node:util';

import { Chess } from 'chess.js';

import {
  BOT_PRESETS,
  findBotPreset,
  goTokens,
  resolveBotRating,
  type BotPreset
} from '../../src/shared/bots.js';
import { resolveDataDir } from '../../src/shared/paths.js';
import { loadBook, pickBookMove } from '../../src/bots/book.js';
import { newBotSeed, seededRandom } from '../../src/bots/random.js';
import {
  botMoveTimeoutMs,
  hostBotSearch,
  openBotSession,
  type BotSession
} from '../../src/bots/runtime.js';
import { numberOption, optionalCount } from './args.js';

interface GameResult {
  /** `null` for a draw or an unfinished game. */
  readonly winner: 'white' | 'black' | null;
  readonly reason: string;
  readonly plies: number;
  readonly movetext: string;
}

interface Side {
  readonly preset: Readonly<BotPreset>;
  readonly rating: number;
  readonly seed: number;
  readonly engine: Readonly<BotSession>;
}

/** Apply a UCI move through the legal-move list, so chess.js also validates it. */
function applyUci(chess: Readonly<Chess>, uci: string): string {
  const legal = chess
    .moves({ verbose: true })
    .find((move) => `${move.from}${move.to}${move.promotion ?? ''}` === uci);
  if (!legal) throw new Error(`Engine returned an illegal move: "${uci}" in ${chess.fen()}.`);

  const played = chess.move({
    from: legal.from,
    to: legal.to,
    ...(legal.promotion ? { promotion: legal.promotion } : {})
  });
  return played.san;
}

function movetext(sans: readonly string[]): string {
  const tokens: string[] = [];
  sans.forEach((san, index) => {
    tokens.push(index % 2 === 0 ? `${index / 2 + 1}. ${san}` : san);
  });
  return tokens.join(' ');
}

function finalResult(chess: Readonly<Chess>, plies: number): GameResult {
  const history = movetext(chess.history());
  if (chess.isCheckmate()) {
    return {
      winner: chess.turn() === 'w' ? 'black' : 'white',
      reason: 'checkmate',
      plies,
      movetext: history
    };
  }
  if (chess.isStalemate()) return { winner: null, reason: 'stalemate', plies, movetext: history };
  if (chess.isInsufficientMaterial()) {
    return { winner: null, reason: 'insufficient material', plies, movetext: history };
  }
  if (chess.isThreefoldRepetition()) {
    return { winner: null, reason: 'threefold repetition', plies, movetext: history };
  }
  if (chess.isDrawByFiftyMoves()) {
    return { winner: null, reason: 'fifty-move rule', plies, movetext: history };
  }
  if (chess.isDraw()) return { winner: null, reason: 'draw', plies, movetext: history };
  return { winner: null, reason: 'move limit', plies, movetext: history };
}

/** One game between two running sessions. */
async function playGame(
  white: Readonly<Side>,
  black: Readonly<Side>,
  bookPlies: number | null,
  book: ReturnType<typeof loadBook>,
  maxPlies: number
): Promise<GameResult> {
  const chess = new Chess();
  const fens: string[] = [chess.fen()];

  while (!chess.isGameOver() && chess.history().length < maxPlies) {
    const side = chess.turn() === 'w' ? white : black;
    const fen = chess.fen();
    const ply = chess.history().length;
    const allowance = bookPlies ?? side.preset.bookPlies;
    const random = seededRandom((side.seed + ply * 0x9e3779b1) >>> 0);
    const history = fens.slice(0, Math.max(0, fens.length - 1)).slice(-8);

    const theory = book && ply < allowance ? pickBookMove(fen, book, random) : null;
    // oxlint-disable-next-line no-await-in-loop -- the engines take turns by definition
    const engineMove = await side.engine.move(
      fen,
      goTokens(hostBotSearch(side.preset), null),
      botMoveTimeoutMs(side.preset),
      { history, ply }
    );
    const uci = theory ?? engineMove;
    if (!uci) throw new Error(`${side.preset.id} returned no move for ${fen}.`);

    applyUci(chess, uci);
    fens.push(chess.fen());
  }

  return finalResult(chess, chess.history().length);
}

function sideKey(side: Readonly<Side>): string {
  return `${side.preset.id}:${side.rating}`;
}

function findPreset(id: string | undefined): Readonly<BotPreset> {
  const preset = findBotPreset(id ?? '');
  if (!preset) {
    throw new Error(
      `Unknown bot "${id ?? ''}". Use: ${BOT_PRESETS.map((entry) => entry.id).join(', ')}.`
    );
  }
  return preset;
}

function numeric(value: string | undefined): number | undefined {
  return value === undefined ? undefined : Number(value);
}

function seedOption(value: string | undefined): number {
  if (value === undefined) return newBotSeed();
  const seed = Number(value);
  if (!Number.isInteger(seed) || seed < 0) {
    throw new Error('--seed must be a non-negative integer.');
  }
  return seed;
}


/** `pnpm bots -- match --white maia3 --rating-white 1100 --black maia3 --rating-black 1900` */
export async function matchCommand(argv: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      white: { type: 'string' },
      black: { type: 'string' },
      'rating-white': { type: 'string' },
      'rating-black': { type: 'string' },
      'seed-white': { type: 'string' },
      'seed-black': { type: 'string' },
      games: { type: 'string', default: '1' },
      'max-plies': { type: 'string', default: '300' },
      'book-plies': { type: 'string' },
      'data-dir': { type: 'string' },
      'engine-white': { type: 'string' },
      'engine-black': { type: 'string' },
      'no-book': { type: 'boolean', default: false },
      moves: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false }
    },
    allowPositionals: false
  });

  if (values.help) {
    console.log(MATCH_USAGE);
    return;
  }

  const whitePreset = findPreset(values.white);
  const blackPreset = findPreset(values.black);
  const whiteRating = resolveBotRating(whitePreset, numeric(values['rating-white']));
  const blackRating = resolveBotRating(blackPreset, numeric(values['rating-black']));
  const whiteSeed = seedOption(values['seed-white']);
  const blackSeed = seedOption(values['seed-black']);
  const games = numberOption(values.games, 1, '--games');
  const maxPlies = numberOption(values['max-plies'], 300, '--max-plies');
  const bookPlies = optionalCount(values['book-plies'], '--book-plies');
  const dataDir = values['data-dir'] ? path.resolve(values['data-dir']) : resolveDataDir();
  const book = values['no-book'] ? null : loadBook(dataDir);

  const white: Side = {
    preset: whitePreset,
    rating: whiteRating,
    seed: whiteSeed,
    engine: await openBotSession(
      whitePreset,
      whiteRating,
      whiteSeed,
      dataDir,
      values['engine-white'] ?? null
    )
  };
  const black: Side = {
    preset: blackPreset,
    rating: blackRating,
    seed: blackSeed,
    engine: await openBotSession(
      blackPreset,
      blackRating,
      blackSeed,
      dataDir,
      values['engine-black'] ?? null
    )
  };
  console.log(`White: ${white.engine.engineName} (rating ${whiteRating}, seed ${whiteSeed})`);
  console.log(`Black: ${black.engine.engineName} (rating ${blackRating}, seed ${blackSeed})`);

  const score: Record<string, number> = {};
  let draws = 0;

  try {
    for (let index = 0; index < games; index += 1) {
      const swap = index % 2 === 1;
      const asWhite = swap ? black : white;
      const asBlack = swap ? white : black;

      console.log(
        `\nGame ${index + 1}: ${asWhite.preset.name}${asWhite.rating > 0 ? ` ${asWhite.rating}` : ''}` +
          ` (white) vs ${asBlack.preset.name}${asBlack.rating > 0 ? ` ${asBlack.rating}` : ''} (black)`
      );
      // oxlint-disable-next-line no-await-in-loop -- games are played one at a time
      await Promise.all([asWhite.engine.newGame(), asBlack.engine.newGame()]);
      // oxlint-disable-next-line no-await-in-loop -- games are played one at a time
      const result = await playGame(asWhite, asBlack, bookPlies, book, maxPlies);

      if (result.winner === null) {
        draws += 1;
      } else {
        const winner = result.winner === 'white' ? asWhite : asBlack;
        const key = sideKey(winner);
        score[key] = (score[key] ?? 0) + 1;
      }

      const outcome =
        result.winner === null
          ? `1/2-1/2 (${result.reason})`
          : `${result.winner === 'white' ? '1-0' : '0-1'} (${result.reason})`;
      console.log(`  ${outcome} after ${result.plies} plies`);
      if (values.moves) console.log(`  ${result.movetext}`);
    }
  } finally {
    await Promise.all([white.engine.dispose(), black.engine.dispose()]);
  }

  const mirrored = sideKey(white) === sideKey(black);
  const lines = [`\n${games} games, ${draws} drawn`];
  for (const side of mirrored ? [white] : [white, black]) {
    const points = score[sideKey(side)] ?? 0;
    const label = `${side.preset.name}${side.rating > 0 ? ` ${side.rating}` : ''}`;
    lines.push(`  ${label}: ${points} wins (${((points / games) * 100).toFixed(0)}% of the games)`);
  }
  console.log(lines.join('\n'));
}

const MATCH_USAGE = `Play a match between two catalog bots, in-process

  pnpm bots -- match --white <id> --black <id> [options]

Options:
  --white <id>           Bot that starts as White
  --black <id>           Bot that starts as Black
  --rating-white <n>     White's relative rating (Maia-3: 600-2600)
  --rating-black <n>     Black's relative rating
  --seed-white <n>       White's seed (a random one otherwise)
  --seed-black <n>       Black's seed
  --games <n>            Games to play, colours alternate (default: 1)
  --max-plies <n>        Adjudicate as unfinished after this many plies (default: 300)
  --book-plies <n>       Opening plies both bots answer from the book
  --data-dir <dir>       Data directory holding engine/bots and openings
  --engine-white <path>  Override White's engine binary (or ONNX model path)
  --engine-black <path>  Override Black's engine binary (or ONNX model path)
  --no-book              Never use the opening book
  --moves                Print each game's moves`;

