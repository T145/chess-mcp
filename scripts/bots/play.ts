/**
 * Play a seat in a real chess-mcp game as an external bot.
 *
 * The bot is an ordinary HTTP client holding a seat token, so it works against
 * the same GameStore as the browser, MCP agents, and the server's own bot seats.
 */
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import {
  botDisplayName,
  findBotPreset,
  goTokens,
  resolveBotRating,
  type BotPreset
} from '../../src/shared/bots.js';
import { resolveDataDir } from '../../src/shared/paths.js';
import { remainingMs } from '../../src/shared/timeControl.js';
import type {
  Color,
  CreateGameResponse,
  JoinGameResponse,
  PublicGame
} from '../../src/shared/protocol.js';
import { loadBook, pickBookMove } from '../../src/bots/book.js';
import { boardHistory } from '../../src/bots/history.js';
import { newBotSeed, seededRandom } from '../../src/bots/random.js';
import {
  botMoveTimeoutMs,
  hostBotSearch,
  openBotSession,
  type BotSession
} from '../../src/bots/runtime.js';
import { numberOption, optionalCount } from './args.js';

interface RequestOptions {
  readonly method?: string;
  readonly body?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function request<T>(
  baseUrl: string,
  apiPath: string,
  options?: RequestOptions
): Promise<T> {
  const headers = new Headers();
  if (options?.body !== undefined) headers.set('content-type', 'application/json');

  const response = await fetch(`${baseUrl}${apiPath}`, { ...options, headers });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      isRecord(body) && typeof body.error === 'string'
        ? body.error
        : `${response.status} ${response.statusText}`;
    throw new Error(`${apiPath}: ${detail}`);
  }
  // The API is same-origin and its response shapes are defined by the server.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- untyped JSON is the boundary contract
  return body as T;
}

function gamePath(id: string): string {
  return `/api/games/${encodeURIComponent(id)}`;
}

function colorOption(value: string | undefined, label: string): Color {
  if (value === 'white' || value === 'black') return value;
  throw new Error(`${label} must be "white" or "black".`);
}

interface Claim {
  readonly gameId: string;
  readonly seat: Color;
  readonly token: string;
}

interface ClaimValues {
  readonly name?: string;
  readonly create?: string;
  readonly game?: string;
  readonly seat?: string;
}

async function claimSeat(
  baseUrl: string,
  name: string,
  values: Readonly<ClaimValues>
): Promise<Claim> {
  const displayName = values.name?.trim() ? values.name.trim() : name;

  if (values.create !== undefined) {
    const seat = colorOption(values.create, '--create');
    const created = await request<CreateGameResponse>(baseUrl, '/api/games', {
      method: 'POST',
      body: JSON.stringify({ name: displayName, color: seat })
    });
    if (!created.token || !created.seat) {
      throw new Error('The server did not return a seat token for the created game.');
    }
    console.log(`Created game ${created.game.id} as ${seat}. Watch it at ${baseUrl}/`);
    return { gameId: created.game.id, seat, token: created.token };
  }

  const gameId = values.game?.trim().toLowerCase() ?? '';
  if (!gameId) throw new Error('Pass --create <color>, or --game <id> with --seat <color>.');
  const seat = colorOption(values.seat, '--seat');
  const joined = await request<JoinGameResponse>(baseUrl, `${gamePath(gameId)}/join`, {
    method: 'POST',
    body: JSON.stringify({ name: displayName, seat })
  });
  console.log(`Joined game ${gameId} as ${seat} (${joined.game.seats[seat].name}).`);
  return { gameId, seat, token: joined.token };
}

/** Poll the game and answer moves until it ends or the ply cap is reached. */
async function playGame(
  baseUrl: string,
  claim: Readonly<Claim>,
  preset: Readonly<BotPreset>,
  seed: number,
  engine: Readonly<BotSession>,
  bookPlies: number | null,
  book: ReturnType<typeof loadBook>,
  pollMs: number,
  maxPlies: number
): Promise<void> {
  const { gameId, seat, token } = claim;
  const other: Color = seat === 'white' ? 'black' : 'white';
  const gameUrl = gamePath(gameId);

  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- one poll per iteration, by design
    const { game } = await request<{ game: PublicGame }>(baseUrl, gameUrl);

    if (game.status.phase !== 'playing') {
      const winner = game.status.winner ? ` - ${game.status.winner} wins` : '';
      console.log(`Game over: ${game.status.reason}${winner}.`);
      console.log(game.pgn);
      return;
    }

    if (game.moves.length > maxPlies) {
      console.log(`Stopping after ${game.moves.length} plies (raise --max-plies to keep playing).`);
      return;
    }

    if (game.seats[other].kind === 'open' || game.turn !== seat) {
      // oxlint-disable-next-line no-await-in-loop -- wait for the opponent's move
      await sleep(pollMs);
      continue;
    }

    const fen = game.fen;
    const now = Date.now();
    const clock = game.clock
      ? {
          whiteMs: remainingMs(game.clock, 'white', now),
          blackMs: remainingMs(game.clock, 'black', now),
          incrementMs: game.clock.incrementMs,
          turn: game.turn
        }
      : null;
    const random = seededRandom((seed + game.moves.length * 0x9e3779b1) >>> 0);
    const allowance = bookPlies ?? preset.bookPlies;
    const theory = book && game.moves.length < allowance ? pickBookMove(fen, book, random) : null;

    // oxlint-disable-next-line no-await-in-loop -- a bot answers one move at a time
    const engineMove = await engine.move(
      fen,
      goTokens(hostBotSearch(preset), clock),
      botMoveTimeoutMs(preset),
      {
        history: boardHistory(
          game.initialFen,
          game.moves.map((move) => move.san)
        ),
        ply: game.moves.length
      }
    );
    const move = theory ?? engineMove;
    if (!move) throw new Error(`${preset.id} returned no move for ${fen}.`);

    // Re-check before applying: the opponent may have resigned or flagged.
    // oxlint-disable-next-line no-await-in-loop -- one move is posted per iteration
    const after = await request<{ game: PublicGame }>(baseUrl, gameUrl);
    if (
      after.game.status.phase !== 'playing' ||
      after.game.turn !== seat ||
      after.game.fen !== fen
    ) {
      continue;
    }

    // oxlint-disable-next-line no-await-in-loop -- one move is posted per iteration
    const played = await request<{ game: PublicGame }>(baseUrl, `${gameUrl}/moves`, {
      method: 'POST',
      body: JSON.stringify({ move, token, note: `${preset.name} (${preset.id})` })
    });
    console.log(`${seat === 'white' ? 'W' : 'B'} ${played.game.lastMove?.san ?? move}`);
  }
}


/** `pnpm bots -- play --bot maia3 --rating 1500 --create white` */
export async function playCommand(argv: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      bot: { type: 'string' },
      rating: { type: 'string' },
      seed: { type: 'string' },
      create: { type: 'string' },
      game: { type: 'string' },
      seat: { type: 'string' },
      name: { type: 'string' },
      url: { type: 'string', default: `http://127.0.0.1:${process.env.PORT ?? '6464'}` },
      poll: { type: 'string', default: '200' },
      'max-plies': { type: 'string', default: '600' },
      'book-plies': { type: 'string' },
      'data-dir': { type: 'string' },
      engine: { type: 'string' },
      'no-book': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false }
    },
    allowPositionals: false
  });

  if (values.help) {
    console.log(PLAY_USAGE);
    return;
  }

  const preset = findBotPreset(values.bot ?? '');
  if (!preset) throw new Error('Pass --bot <id>. Run `pnpm bots -- list` to see the catalog.');
  const rating = resolveBotRating(
    preset,
    values.rating === undefined ? undefined : Number(values.rating)
  );
  const seed = values.seed === undefined ? newBotSeed() : Number(values.seed);
  if (!Number.isInteger(seed) || seed < 0) {
    throw new Error('--seed must be a non-negative integer.');
  }

  const dataDir = values['data-dir'] ? path.resolve(values['data-dir']) : resolveDataDir();
  const baseUrl = (values.url ?? '').replace(/\/+$/u, '');
  const book = values['no-book'] ? null : loadBook(dataDir);
  const engine = await openBotSession(preset, rating, seed, dataDir, values.engine ?? null);

  console.log(`Engine: ${engine.engineName}`);
  console.log(`Bot: ${botDisplayName(preset, rating)} (${preset.ratingNote})`);
  console.log(`Seed: ${seed}${values.seed === undefined ? ' (generated)' : ''}`);
  if (!book && !values['no-book']) {
    console.log('Opening book not found; playing engine moves from move one.');
  }

  try {
    const claim = await claimSeat(baseUrl, botDisplayName(preset, rating), {
      ...(values.name === undefined ? {} : { name: values.name }),
      ...(values.create === undefined ? {} : { create: values.create }),
      ...(values.game === undefined ? {} : { game: values.game }),
      ...(values.seat === undefined ? {} : { seat: values.seat })
    });
    await playGame(
      baseUrl,
      claim,
      preset,
      seed,
      engine,
      optionalCount(values['book-plies'], '--book-plies'),
      book,
      numberOption(values.poll, 200, '--poll'),
      numberOption(values['max-plies'], 600, '--max-plies')
    );
  } finally {
    await engine.dispose();
  }
}

const PLAY_USAGE = `Play a seat as a bot

  pnpm bots -- play --bot <id> --create <white|black> [options]
  pnpm bots -- play --bot <id> --game <id> --seat <white|black> [options]

Options:
  --bot <id>         Catalog id (pnpm bots -- list)
  --rating <n>       Relative rating for ladder bots (Maia-3: 600-2600)
  --seed <n>         Fixed seed for reproducible play (a random one otherwise)
  --create <color>   Create a game and hold that seat
  --game <id>        Join an existing game
  --seat <color>     Seat to claim when joining
  --name <name>      Display name (default: the bot's name and rating)
  --url <url>        Server base URL (default: http://127.0.0.1:6464)
  --poll <ms>        Idle poll interval (default: 200)
  --max-plies <n>    Stop after this many plies (default: 600)
  --book-plies <n>   Opening plies answered from the book (default: the bot's own)
  --data-dir <dir>   Data directory holding engine/bots and openings
  --engine <path>    Override the engine binary or ONNX model file
  --no-book          Never use the opening book`;

