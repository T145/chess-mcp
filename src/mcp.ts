import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { UserError } from './errors.js';
import { formatGameLine, formatReviewState, formatState, formatTokenNotice } from './format.js';
import type { Game, NoteVisibility } from './game.js';
import type { ProfileRoutes } from './profiles/store.js';
import type { ReviewRoutes } from './review/service.js';
import type { Color, ClockConfig, PublicProfile } from './shared/protocol.js';
import { findTimeControlPreset, timeControlIds, toClockConfig } from './shared/timeControl.js';
import type { GameStore } from './store.js';
import { VERSION } from './version.js';

const GAME_ID = z.string().min(1).describe('Game id, for example "3f9c2a1b".');
const SEAT_TOKEN = z
  .string()
  .min(1)
  .optional()
  .describe('Seat token returned by create_game or join_game. Required in seated games.');
const PROFILE_ID = z.string().min(1).describe('Profile id returned by signup or signin.');
const PROFILE_TOKEN = z
  .string()
  .min(1)
  .optional()
  .describe(
    'Session token returned by signup or signin. Acts as the seat token in every game ' +
      'this account holds a seat in.'
  );

/** Resolve a session token or fail with a tool-friendly message. */
function requireProfile(
  profiles: Readonly<ProfileRoutes> | null,
  token: string | undefined
): PublicProfile {
  if (!profiles) throw new UserError('Accounts are not enabled on this server.');
  if (!token) throw new UserError('Pass a session token from signup or signin.');
  const profile = profiles.profileForToken(token);
  if (!profile) throw new UserError('Invalid session token. Sign in with signin.');
  return profile;
}

/** True when nobody holds a seat, i.e. a hotseat game played by one operator. */
function isHotseat(game: Game): boolean {
  return game.seats.white.kind === 'open' && game.seats.black.kind === 'open';
}

/**
 * Move notes an agent may read: its own seat's while the game is running, and
 * everyone's once it is over. A hotseat game has a single operator, so its notes
 * are all that operator's own. A viewer with no seat (a spectator) reads none.
 */
function notesFor(game: Game, viewer: Color | null): NoteVisibility {
  if (!game.isPlaying) return true;
  if (isHotseat(game)) return true;
  return viewer ?? false;
}

/**
 * Resolve the colour a caller is reading as. A seat token proves a seat; a bare
 * `seat` is only trusted while that seat is still open (hotseat), so a spectator
 * cannot name a taken seat to read its notes.
 */
function viewerSeat(
  store: Readonly<GameStore>,
  gameId: string,
  seatToken?: string,
  seat?: Color
): Color | null {
  if (seatToken) return store.playerSeat(gameId, seatToken);
  if (!seat) return null;

  const game = store.get(gameId);
  if (game.seats[seat].kind !== 'open') {
    throw new UserError(
      `The ${seat} seat is claimed; pass its seat_token to read that seat's notes.`
    );
  }
  return seat;
}

interface WaitResult {
  game: Game;
  timedOut: boolean;
  yourTurn: boolean;
}

function waitForMove(
  store: Readonly<GameStore>,
  gameId: string,
  sincePly: number | undefined,
  timeoutSeconds: number,
  seat?: Color
): Promise<WaitResult> {
  const initial = store.get(gameId);
  const baseline = sincePly ?? initial.moveCount;

  if (seat && initial.isPlaying && initial.turn === seat) {
    return Promise.resolve({ game: initial, timedOut: false, yourTurn: true });
  }

  if (initial.moveCount > baseline || !initial.isPlaying) {
    return Promise.resolve({ game: initial, timedOut: false, yourTurn: false });
  }

  return new Promise<WaitResult>((resolve, reject) => {
    let settled = false;
    const cleanups: Array<() => void> = [];

    const cleanup = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const dispose of cleanups) dispose();
    };

    const finish = (result: Readonly<WaitResult>): void => {
      if (settled) return;
      cleanup();
      resolve(result);
    };

    const fail = (error: Readonly<Error>): void => {
      if (settled) return;
      cleanup();
      reject(error);
    };

    const timer = setTimeout(() => {
      finish({ game: store.get(gameId), timedOut: true, yourTurn: false });
    }, timeoutSeconds * 1_000);

    cleanups.push(
      store.subscribe((event) => {
        if (event.type === 'deleted' && event.id === gameId) {
          fail(new UserError(`Game ${gameId} was deleted while waiting.`));
          return;
        }
        if (event.type !== 'game' || event.game.id !== gameId) return;
        if (event.game.moves.length > baseline || event.game.status.phase !== 'playing') {
          finish({ game: store.get(gameId), timedOut: false, yourTurn: false });
        }
      })
    );
  });
}

export function createMcpServer(
  store: Readonly<GameStore>,
  review: ReviewRoutes | null = null,
  profiles: Readonly<ProfileRoutes> | null = null
): McpServer {
  const server = new McpServer({
    name: 'chess-mcp',
    version: VERSION
  });

  server.registerTool(
    'signup',
    {
      title: 'Create an account',
      description:
        'Create a local account with a username and password, then sign in. Returns the profile ' +
        'and a session token. Pass the session token as seat_token in every game this account ' +
        'plays, or as profile_token when creating or joining a game.',
      inputSchema: z.object({
        username: z
          .string()
          .min(3)
          .max(24)
          .describe('Unique username: 3-24 lowercase letters, digits, ".", "_", or "-".'),
        password: z.string().min(8).max(200).describe('Password, at least 8 characters.'),
        name: z
          .string()
          .min(1)
          .max(40)
          .optional()
          .describe('Display name shown to opponents; defaults to the username.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ username, password, name }) => {
      if (!profiles) throw new UserError('Accounts are not enabled on this server.');
      const auth = profiles.signup({
        username,
        password,
        ...(name ? { name } : {})
      });
      const text = [
        `Created account @${auth.profile.username ?? username} (${auth.profile.name}).`,
        `Profile id: ${auth.profile.id}`,
        '',
        `Session token: ${auth.sessionToken}`,
        'Keep this token secret. It is the seat token for every game this account plays,',
        'and it survives a server restart. Call signin again if you lose it.'
      ].join('\n');
      return { content: [{ type: 'text', text }] };
    }
  );

  server.registerTool(
    'signin',
    {
      title: 'Sign in',
      description:
        'Sign in with a username and password. Returns the profile and a session token for ' +
        'seat_token/profile_token calls.',
      inputSchema: z.object({
        username: z.string().min(1).max(64).describe('Account username.'),
        password: z.string().min(1).max(200).describe('Account password.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ username, password }) => {
      if (!profiles) throw new UserError('Accounts are not enabled on this server.');
      const auth = profiles.signin(username, password);
      const text = [
        `Signed in as @${auth.profile.username ?? username} (${auth.profile.name}).`,
        `Profile id: ${auth.profile.id}`,
        '',
        `Session token: ${auth.sessionToken}`,
        'Keep this token secret and pass it as seat_token or profile_token.'
      ].join('\n');
      return { content: [{ type: 'text', text }] };
    }
  );

  server.registerTool(
    'signout',
    {
      title: 'Sign out',
      description: 'End a session token so it no longer works.',
      inputSchema: z.object({
        session_token: z.string().min(1).describe('Session token returned by signup or signin.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    ({ session_token }) => {
      if (!profiles) throw new UserError('Accounts are not enabled on this server.');
      profiles.signout(session_token);
      return { content: [{ type: 'text', text: 'Signed out.' }] };
    }
  );

  server.registerTool(
    'get_profile',
    {
      title: 'Get an account profile',
      description:
        'Read a profile by id or session token, including the games where the account holds a seat.',
      inputSchema: z.object({
        profile_id: PROFILE_ID.optional(),
        profile_token: PROFILE_TOKEN
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ profile_id, profile_token }) => {
      if (!profiles) throw new UserError('Accounts are not enabled on this server.');
      const profile = profile_token
        ? requireProfile(profiles, profile_token)
        : profile_id
          ? profiles.get(profile_id)
          : null;
      if (!profile) throw new UserError('Pass a profile_id or a session token.');

      const games = store.gamesForProfile(profile.id);
      const lines = [
        `Profile ${profile.id}${profile.username ? ` (@${profile.username})` : ''} (${profile.name})`,
        games.length === 0
          ? 'No games yet. Call create_game or join_game with this session token.'
          : `Games (${games.length}):`
      ];
      for (const game of games) lines.push(formatGameLine(game));
      return { content: [{ type: 'text', text: lines.join('\n') }] };
    }
  );

  server.registerTool(
    'create_game',
    {
      title: 'Create a chess game',
      description:
        'Create a standard chess game and claim the white seat, black seat, or no seat (hotseat). ' +
        'Optionally set a clock preset. Returns a game id and a seat token. Keep the token and ' +
        'pass it to make_move, draw, and resign. Pass the session token from signin/signup as profile_token to attach the seat to the account.',
      inputSchema: z.object({
        as: z
          .enum(['white', 'black', 'none'])
          .default('white')
          .describe('Seat to claim. Use "none" to leave both seats open for hotseat play.'),
        name: z
          .string()
          .min(1)
          .max(40)
          .optional()
          .describe('Display name for your seat. Optional when profile_token is given.'),
        time_control: z
          .string()
          .optional()
          .describe(
            `Optional clock preset: ${timeControlIds()}. Omit for an untimed game. ` +
              'The side to move is flagged when its time runs out.'
          ),
        profile_token: PROFILE_TOKEN
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ as, name, time_control, profile_token }) => {
      let timeControl: ClockConfig | null = null;
      if (time_control) {
        const preset = findTimeControlPreset(time_control);
        if (!preset) {
          throw new UserError(
            `Unknown time control "${time_control}". Use one of: ${timeControlIds()}.`
          );
        }
        timeControl = toClockConfig(preset);
      }

      const profile = profile_token ? requireProfile(profiles, profile_token) : null;
      const displayName = profile?.name ?? name ?? 'LLM';
      const created = store.create({
        as,
        name: displayName,
        kind: 'llm',
        timeControl,
        profileId: profile?.id ?? null
      });
      const lines = [`Created game ${created.game.id}.`];

      if (created.seat && created.token) {
        lines.push('', formatTokenNotice(created.seat, displayName, created.token), '', `Your opponent can join the open seat or watch at the local web app. Use get_game or wait_for_move next.`);
      } else {
        lines.push(
          '',
          'Both seats are open. Use join_game with the game id to claim a seat.'
        );
      }

      const game = store.get(created.game.id);
      lines.push('', formatState(game, { revealNotes: notesFor(game, created.seat) }));
      return { content: [{ type: 'text', text: lines.join('\n') }] };
    }
  );

  server.registerTool(
    'join_game',
    {
      title: 'Join an open seat',
      description:
        'Claim an open white or black seat in an existing game. Returns the game state and a seat token. ' +
        'Keep the token and pass it to make_move, draw, and resign. Pass the session token from signin as profile_token to join as an account.',
      inputSchema: z.object({
        game_id: GAME_ID,
        seat: z.enum(['white', 'black']).describe('Open seat to claim.'),
        name: z
          .string()
          .min(1)
          .max(40)
          .optional()
          .describe('Your display name. Optional when profile_token is given.'),
        profile_token: PROFILE_TOKEN
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ game_id, seat, name, profile_token }) => {
      const profile = profile_token ? requireProfile(profiles, profile_token) : null;
      if (!profile && !name) {
        throw new UserError('Pass a name, or pass a profile_token to join with a profile.');
      }
      const displayName = profile?.name ?? name ?? 'LLM';
      const joined = store.join(game_id, seat, displayName, 'llm', profile?.id ?? null);
      const game = store.get(joined.game.id);
      return {
        content: [
          {
            type: 'text',
            text: [
              `Joined game ${joined.game.id} as ${seat}.`,
              '',
              formatTokenNotice(seat, displayName, joined.token),
              '',
              formatState(game, { revealNotes: notesFor(game, joined.seat) })
            ].join('\n')
          }
        ]
      };
    }
  );

  server.registerTool(
    'list_games',
    {
      title: 'List active games',
      description: 'List active chess games with players, turn, status, and last move.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    () => {
      const games = store.list();
      const text =
        games.length === 0
          ? 'No active games. Use create_game to start one.'
          : games.map((game) => formatGameLine(game)).join('\n');
      return { content: [{ type: 'text', text }] };
    }
  );

  server.registerTool(
    'get_game',
    {
      title: 'Get a game',
      description:
        'Get the full state of a game: board, players, turn, check/result status, FEN, PGN, and legal moves. ' +
        'Pass seat_token to read your own move notes; the opponent’s notes stay hidden until the game ends.',
      inputSchema: z.object({ game_id: GAME_ID, seat_token: SEAT_TOKEN }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ game_id, seat_token }) => {
      const game = store.get(game_id);
      const viewer = viewerSeat(store, game_id, seat_token);
      return {
        content: [{ type: 'text', text: formatState(game, { revealNotes: notesFor(game, viewer) }) }]
      };
    }
  );

  server.registerTool(
    'make_move',
    {
      title: 'Make a move',
      description:
        'Play a move in SAN (e4, Nf3, O-O, e8=Q) or UCI (e2e4, e7e8q) notation. ' +
        'Seat tokens are required in seated games and are checked against the side to move.',
      inputSchema: z.object({
        game_id: GAME_ID,
        move: z
          .string()
          .min(1)
          .describe('SAN or UCI move. Examples: "Nf3", "O-O", "e2e4", "e7e8q".'),
        seat_token: SEAT_TOKEN,
        note: z
          .string()
          .max(500)
          .optional()
          .describe(
            'Reasoning saved with the move: it is written into the PGN as a {comment} and returned ' +
              'back to YOU by wait_for_move/get_game — your opponent cannot read it while the game ' +
              'is running. Make it a check you actually ran rather than a plan: quote the FEN you ' +
              'moved from, name the defender behind every "this is safe" claim, and for a capture ' +
              'or pawn move name the squares it vacates plus any enemy slider that now sees through them.'
          )
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ game_id, move, seat_token, note }) => {
      const updated = store.move(game_id, move, seat_token, note);
      const played = updated.lastMove?.san ?? move;
      const game = store.get(game_id);
      // The move just played is the caller's own, so a tokenless hotseat mover
      // is identified by the colour of that last move.
      const viewer = viewerSeat(store, game_id, seat_token) ?? updated.lastMove?.color ?? null;
      return {
        content: [
          {
            type: 'text',
            text: `Played ${played}.\n\n${formatState(game, {
              includePgn: false,
              revealNotes: notesFor(game, viewer)
            })}`
          }
        ]
      };
    }
  );

  server.registerTool(
    'wait_for_move',
    {
      title: 'Wait for the opponent',
      description:
        'Wait for the next move, the game to end, or the timeout. Pass your seat_token: ' +
        'if it is already your turn, this returns immediately. Otherwise it blocks until the ' +
        'opponent moves, then returns the updated board for your make_move call.',
      inputSchema: z.object({
        game_id: GAME_ID,
        since_ply: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Return immediately if the game already has more plies than this.'),
        timeout_seconds: z
          .number()
          .int()
          .min(1)
          .max(120)
          .default(30)
          .describe('Maximum time to wait, in seconds.'),
        seat_token: SEAT_TOKEN,
        seat: z
          .enum(['white', 'black'])
          .optional()
          .describe('Only for hotseat games where no seat token exists.')
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    async ({ game_id, since_ply, timeout_seconds, seat_token, seat }) => {
      const playerSeat = viewerSeat(store, game_id, seat_token, seat) ?? undefined;

      const result = await waitForMove(store, game_id, since_ply, timeout_seconds, playerSeat);
      const status = result.game.currentStatus;
      const prefix = result.yourTurn
        ? 'It is your turn. Call make_move now.'
        : status.phase === 'playing'
          ? result.timedOut
            ? `No move within ${timeout_seconds} seconds. Call wait_for_move again if the game is still active.`
            : 'Move received.'
          : `The game is over: ${status.reason}.`;
      return {
        content: [
          {
            type: 'text',
            text: `${prefix}\n\n${formatState(result.game, {
              includePgn: false,
              revealNotes: notesFor(result.game, playerSeat ?? null)
            })}`
          }
        ]
      };
    }
  );

  server.registerTool(
    'draw',
    {
      title: 'Offer, accept, or decline a draw',
      description:
        'Manage a draw offer. "offer" proposes a draw, "accept" agrees to the opponent’s offer, ' +
        'and "decline" rejects it. Seat tokens are required in seated games.',
      inputSchema: z.object({
        game_id: GAME_ID,
        action: z.enum(['offer', 'accept', 'decline']),
        seat_token: SEAT_TOKEN,
        seat: z
          .enum(['white', 'black'])
          .optional()
          .describe('Only for hotseat games where no seat token exists.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ game_id, action, seat_token, seat }) => {
      const viewer = viewerSeat(store, game_id, seat_token, seat);
      store.draw(game_id, action, seat_token, seat);
      const message =
        action === 'offer'
          ? 'Draw offered.'
          : action === 'accept'
            ? 'Draw accepted.'
            : 'Draw offer declined.';
      const game = store.get(game_id);
      return {
        content: [
          {
            type: 'text',
            text: `${message}\n\n${formatState(game, {
              includePgn: false,
              revealNotes: notesFor(game, viewer)
            })}`
          }
        ]
      };
    }
  );

  server.registerTool(
    'resign',
    {
      title: 'Resign a game',
      description: 'Resign from a game. Seat tokens are required in seated games.',
      inputSchema: z.object({
        game_id: GAME_ID,
        seat_token: SEAT_TOKEN,
        seat: z
          .enum(['white', 'black'])
          .optional()
          .describe('Only for hotseat games where no seat token exists.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    ({ game_id, seat_token, seat }) => {
      const viewer = viewerSeat(store, game_id, seat_token, seat);
      store.resign(game_id, seat_token, seat);
      const game = store.get(game_id);
      return {
        content: [
          {
            type: 'text',
            text: `Resigned.\n\n${formatState(game, {
              includePgn: false,
              revealNotes: notesFor(game, viewer)
            })}`
          }
        ]
      };
    }
  );

  server.registerTool(
    'review_game',
    {
      title: 'Review a finished game',
      description:
        'Run Stockfish analysis on a finished game and return accuracy, move labels ' +
        '(brilliant/great/best/excellent/good/inaccuracy/mistake/blunder), and key moments. ' +
        'Waits for the engine to finish installing if the first-run download is in progress.',
      inputSchema: z.object({
        game_id: GAME_ID,
        wait_seconds: z
          .number()
          .int()
          .min(1)
          .max(120)
          .default(30)
          .describe('How long to wait for the analysis to complete.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    async ({ game_id, wait_seconds }) => {
      if (!review) {
        throw new UserError('Engine review is not enabled on this server.');
      }

      let state = review.start(game_id);
      if (state.phase === 'queued' || state.phase === 'running') {
        state = await review.waitForCompletion(game_id, wait_seconds * 1_000);
      }
      return { content: [{ type: 'text', text: formatReviewState(state) }] };
    }
  );

  return server;
}
