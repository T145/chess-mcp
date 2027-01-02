import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { newBotSeed } from '../../bots/random.js';
import { resolveBotSeat, type ResolvedBotSeat } from '../../bots/seat.js';
import { UserError } from '../../errors.js';
import { formatGameLine, formatState, formatTokenNotice } from '../../format.js';
import type { ClockConfig, Color, PublicGame } from '../../shared/protocol.js';
import { findTimeControlPreset, timeControlIds, toClockConfig } from '../../shared/timeControl.js';
import type { McpContext } from '../context.js';
import { notesFor, requireProfile, viewerSeat, waitForMove } from '../gameHelpers.js';
import { textResult } from '../result.js';
import { GAME_ID, HOTSEAT_SEAT, PROFILE_TOKEN, SEAT_TOKEN } from '../schemas.js';

/** One line per game, or the hint to show when there is nothing to list. */
function gameLines(games: readonly PublicGame[], whenEmpty: string): string {
  return games.length === 0 ? whenEmpty : games.map((game) => formatGameLine(game)).join('\n');
}

/** Game lifecycle and play tools: create/join/list/get/move/wait/draw/resign. */
export function registerGameTools(server: McpServer, ctx: Readonly<McpContext>): void {
  const { store, profiles, bots } = ctx;

  server.registerTool(
    'create_game',
    {
      title: 'Create a chess game',
      description:
        'Start a new game: claim the white seat, the black seat, or no seat (as="none", a hotseat game). ' +
        'Optionally set a clock preset, a custom starting position with fen, and seat a bot opposite you ' +
        'with bot (preset id) and bot_rating for an LLM-vs-bot game: the server answers the bot moves, ' +
        'so your loop is only wait_for_move / make_move. ' +
        'Use join_game instead to take an open seat in a game that already exists. ' +
        'Returns a game id and, when you hold a seat, a seat token.',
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
        fen: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe(
            'Starting position as a FEN, e.g. "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1". ' +
              'Omit for the standard initial position.'
          ),
        bot: z
          .string()
          .min(1)
          .max(40)
          .optional()
          .describe(
            'Bot preset id to seat as your opponent: maia3 (human-like, uses bot_rating), 4ku, koivisto, ' +
              'stockfish, lc0, reckless, plentychess, pawnocchio, or integral. Takes the side you did not claim.'
          ),
        bot_rating: z
          .number()
          .int()
          .min(0)
          .max(5000)
          .optional()
          .describe(
            'Relative rating for a bot with a ladder (maia3: 600, 800, 1000, 1100, 1200 … 2600; default 1500).'
          ),
        profile_token: PROFILE_TOKEN
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ as, name, time_control, fen, profile_token, bot, bot_rating }) => {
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

      // Validate the bot before anything is created: a rejected seat must not
      // leave an empty game behind.
      let botSeat: ResolvedBotSeat | null = null;
      if (bot !== undefined) {
        if (as === 'none') {
          throw new UserError(
            'A bot needs a side to play: pass as="white" or as="black" to face it yourself, ' +
              'or create the game and let join_game claim the open seat.'
          );
        }
        botSeat = resolveBotSeat(bots, {
          presetId: bot,
          ...(bot_rating === undefined ? {} : { rating: bot_rating })
        });
      }

      const profile = profile_token ? requireProfile(profiles, profile_token) : null;
      const displayName = profile?.name ?? name ?? 'LLM';
      const created = store.create({
        as,
        name: displayName,
        kind: 'llm',
        timeControl,
        fen: fen ?? null,
        profileId: profile?.id ?? null
      });
      if (botSeat && created.seat) {
        const seat: Color = created.seat === 'white' ? 'black' : 'white';
        store.fillBotSeat(created.game.id, seat, {
          presetId: botSeat.presetId,
          rating: botSeat.rating,
          seed: newBotSeed(),
          name: botSeat.name
        });
      }
      const lines = [`Created game ${created.game.id}.`];

      if (created.seat && created.token) {
        lines.push(
          '',
          formatTokenNotice(created.seat, displayName, created.token),
          '',
          botSeat
            ? `${botSeat.name} (bot) holds the other seat and answers on its own. Use get_game or wait_for_move next.`
            : 'Your opponent can join the open seat or watch at the local web app. Use get_game or wait_for_move next.'
        );
      } else {
        lines.push('', 'Both seats are open. Use join_game with the game id to claim a seat.');
      }

      const game = store.get(created.game.id);
      lines.push('', formatState(game, { revealNotes: notesFor(game, created.seat) }));
      return textResult(lines.join('\n'));
    }
  );

  server.registerTool(
    'join_game',
    {
      title: 'Join an open seat',
      description:
        'Take an open white or black seat in a game that already exists; use create_game to start one. ' +
        'Returns the game state and a seat token.',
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
      return textResult(
        [
          `Joined game ${joined.game.id} as ${seat}.`,
          '',
          formatTokenNotice(seat, displayName, joined.token),
          '',
          formatState(game, { revealNotes: notesFor(game, joined.seat) })
        ].join('\n')
      );
    }
  );

  server.registerTool(
    'list_games',
    {
      title: 'List saved games',
      description:
        'List every game stored on this server, live and finished, with players, turn, status, and ' +
        'last move — the finished ones are what review_game takes. Use list_active_games for only ' +
        'the games still in progress, or list_platform_games for games on a linked account.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    () => textResult(gameLines(store.list(), 'No games yet. Use create_game to start one.'))
  );

  server.registerTool(
    'list_active_games',
    {
      title: 'List games in progress',
      description:
        'List only the games still in progress, with players, turn, status, and last move: the ' +
        'games you can move in or wait on. Use list_games to include the finished ones.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    () =>
      textResult(
        gameLines(
          store.list().filter((game) => game.status.phase === 'playing'),
          'No active games. Use create_game to start one.'
        )
      )
  );

  server.registerTool(
    'get_game',
    {
      title: 'Get a game',
      description:
        'Read one game in full: board, players, turn, check/result status, FEN, PGN, and legal moves. ' +
        'Pass seat_token to read your own move notes; the opponent’s notes stay hidden until the game ends.',
      inputSchema: z.object({ game_id: GAME_ID, seat_token: SEAT_TOKEN }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    ({ game_id, seat_token }) => {
      const game = store.get(game_id);
      const viewer = viewerSeat(store, game_id, seat_token);
      return textResult(formatState(game, { revealNotes: notesFor(game, viewer) }));
    }
  );

  server.registerTool(
    'make_move',
    {
      title: 'Make a move',
      description: 'Play a move in SAN (e4, Nf3, O-O, e8=Q) or UCI (e2e4, e7e8q) notation.',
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
      return textResult(
        `Played ${played}.\n\n${formatState(game, {
          includePgn: false,
          revealNotes: notesFor(game, viewer)
        })}`
      );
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
        seat: HOTSEAT_SEAT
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
      return textResult(
        `${prefix}\n\n${formatState(result.game, {
          includePgn: false,
          revealNotes: notesFor(result.game, playerSeat ?? null)
        })}`
      );
    }
  );

  server.registerTool(
    'draw',
    {
      title: 'Offer, accept, or decline a draw',
      description:
        'Manage a draw offer. "offer" proposes a draw, "accept" agrees to the opponent’s offer, ' +
        'and "decline" rejects it. Use resign to concede the game instead.',
      inputSchema: z.object({
        game_id: GAME_ID,
        action: z.enum(['offer', 'accept', 'decline']),
        seat_token: SEAT_TOKEN,
        seat: HOTSEAT_SEAT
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
      return textResult(
        `${message}\n\n${formatState(game, {
          includePgn: false,
          revealNotes: notesFor(game, viewer)
        })}`
      );
    }
  );

  server.registerTool(
    'resign',
    {
      title: 'Resign a game',
      description: 'Concede the game immediately. Use draw to offer or accept a draw instead.',
      inputSchema: z.object({
        game_id: GAME_ID,
        seat_token: SEAT_TOKEN,
        seat: HOTSEAT_SEAT
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    ({ game_id, seat_token, seat }) => {
      const viewer = viewerSeat(store, game_id, seat_token, seat);
      store.resign(game_id, seat_token, seat);
      const game = store.get(game_id);
      return textResult(
        `Resigned.\n\n${formatState(game, {
          includePgn: false,
          revealNotes: notesFor(game, viewer)
        })}`
      );
    }
  );
}
