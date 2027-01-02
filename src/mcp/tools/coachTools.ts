import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { UserError } from '../../errors.js';
import type { GameView } from '../../game.js';
import { formatState } from '../../format.js';
import type { GameStore } from '../../store.js';
import type { McpContext } from '../context.js';
import { textResult } from '../result.js';
import { GAME_ID } from '../schemas.js';
import {
  COACH_PERSONALITIES,
  DEFAULT_COACH_PERSONALITY,
  type AttachCoachRequest,
  type CoachMessage,
  type CoachState
} from '../../shared/coach.js';

function transcriptLines(messages: readonly CoachMessage[]): string[] {
  if (messages.length === 0) return ['Chat transcript: no messages yet.'];
  return [
    `Chat transcript (${messages.length}):`,
    ...messages.map(
      (message) =>
        `- ${message.id} ${message.role}${message.ply === null ? '' : ` (ply ${message.ply})`}: ${message.text}`
    )
  ];
}

/** The full coaching brief: personality, current board, and chat history. */
function formatBrief(state: Readonly<CoachState>, game: Readonly<GameView>): string {
  return [
    `Coach brief for game ${game.id}.`,
    `Coach personality: ${state.config.avatar} ${state.config.name} — ${state.config.tagline}`,
    '',
    'System prompt (follow it with every reply):',
    state.config.systemPrompt,
    '',
    formatState(game, { includePgn: false }),
    '',
    ...transcriptLines(state.messages)
  ].join('\n');
}

const PERSONALITY_IDS = COACH_PERSONALITIES.map((personality) => personality.id).join(', ');

/**
 * The coach agent acts for the player, so it authenticates with the player's
 * seat token. A hotseat game has no seat tokens, so anyone at the board may
 * attach or read its coach.
 */
function requireCoachSeat(
  store: Readonly<GameStore>,
  gameId: string,
  seatToken: string | undefined
): void {
  const game = store.get(gameId);
  if (game.seats.white.kind === 'open' && game.seats.black.kind === 'open') return;
  if (!seatToken) {
    throw new UserError(
      "Pass the player's seat_token so only that player's coach can read and post in the chat."
    );
  }
  store.playerSeat(gameId, seatToken);
}

const SEAT_TOKEN_INPUT = z
  .string()
  .min(1)
  .optional()
  .describe(
    "The player's seat_token in this game (required in seated games; hotseat games need none)."
  );

/** Coach agent tools: attach a coach, wait for player activity, and reply. */
export function registerCoachTools(server: McpServer, ctx: Readonly<McpContext>): void {
  const { store, coach } = ctx;
  if (!coach) return;

  server.registerTool(
    'coach_game',
    {
      title: 'Coach a live game',
      description:
        'Attach a coach to a game and return the coaching brief: the personality system prompt to ' +
        'follow, the current board and moves, and the chat transcript. Pass a preset personality ' +
        `(${PERSONALITY_IDS}), or a custom coach with name, avatar, and system_prompt. With no ` +
        'arguments it attaches the default coach, or returns the existing brief without replacing ' +
        'the current coach.',
      inputSchema: z.object({
        game_id: GAME_ID,
        personality: z
          .string()
          .min(1)
          .max(40)
          .optional()
          .describe(`Preset coach id: ${PERSONALITY_IDS}.`),
        name: z.string().min(1).max(40).optional().describe('Display name for a custom coach.'),
        avatar: z
          .string()
          .min(1)
          .max(400_000)
          .optional()
          .describe('Emoji/glyph or http(s)/data image URL for the coach avatar.'),
        system_prompt: z
          .string()
          .min(1)
          .max(4_000)
          .optional()
          .describe('Coaching instructions the LLM must follow on every reply.'),
        seat_token: SEAT_TOKEN_INPUT
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ game_id, personality, name, avatar, system_prompt, seat_token }) => {
      requireCoachSeat(store, game_id, seat_token);
      const existing = coach.state(game_id);
      const requested =
        personality !== undefined ||
        name !== undefined ||
        avatar !== undefined ||
        system_prompt !== undefined;

      const useDefault = !requested && existing === null;
      let state = existing;
      if (state === null || requested) {
        const keepExisting = state !== null && personality === undefined;
        const request: AttachCoachRequest =
          keepExisting && state !== null
            ? {
                ...(state.config.personalityId === null
                  ? {}
                  : { personalityId: state.config.personalityId }),
                name: name ?? state.config.name,
                avatar: avatar ?? state.config.avatar,
                systemPrompt: system_prompt ?? state.config.systemPrompt
              }
            : {
                ...(personality === undefined
                  ? useDefault
                    ? { personalityId: DEFAULT_COACH_PERSONALITY.id }
                    : {}
                  : { personalityId: personality }),
                ...(name === undefined ? {} : { name }),
                ...(avatar === undefined ? {} : { avatar }),
                ...(system_prompt === undefined ? {} : { systemPrompt: system_prompt })
              };
        state = coach.attach(game_id, request);
      }

      const game = store.get(game_id);
      const attachedNote = existing
        ? requested
          ? 'Coach updated.'
          : 'A coach is already attached.'
        : 'Coach attached.';
      return textResult(
        [
          attachedNote,
          'Loop: wait_for_coach_event(game_id, since_ply, since_message_id), then reply with ' +
            'coach_say(game_id, message, ply).',
          '',
          formatBrief(state, game)
        ].join('\n')
      );
    }
  );

  server.registerTool(
    'wait_for_coach_event',
    {
      title: 'Wait for player activity',
      description:
        'Wait for the player to send a chat message or make a move (or for the game to end), for ' +
        '1-120 seconds. Pass since_ply and the last message id from your brief to wait for what ' +
        'happened after it. Returns the updated brief with the player’s new messages and board.',
      inputSchema: z.object({
        game_id: GAME_ID,
        since_ply: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Return immediately if the game already has more plies than this.'),
        since_message_id: z
          .string()
          .min(1)
          .optional()
          .describe('Id of the last chat message you saw; omit to wait for new messages only.'),
        timeout_seconds: z
          .number()
          .int()
          .min(1)
          .max(120)
          .default(30)
          .describe('Maximum time to wait, in seconds.'),
        seat_token: SEAT_TOKEN_INPUT
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    async ({ game_id, since_ply, since_message_id, timeout_seconds, seat_token }) => {
      requireCoachSeat(store, game_id, seat_token);
      const baselinePly = since_ply ?? store.get(game_id).moveCount;
      const result = await coach.waitForEvent(game_id, {
        ...(since_ply === undefined ? {} : { sincePly: since_ply }),
        ...(since_message_id === undefined ? {} : { sinceMessageId: since_message_id }),
        timeoutSeconds: timeout_seconds
      });
      const game = result.game;
      const lastSan = game.toPublic().lastMove?.san;

      let prefix: string;
      if (result.timedOut) {
        prefix = game.isPlaying
          ? `No new player message or move within ${timeout_seconds} seconds. ` +
            'Call wait_for_coach_event again while the game is active.'
          : `The game is over (${game.currentStatus.reason}) and no new chat arrived within ` +
            `${timeout_seconds} seconds. Send a final coach_say if needed; no more moves will arrive.`;
      } else {
        const changes: string[] = [];
        const moves = game.moveCount - baselinePly;
        if (moves > 0) {
          changes.push(
            `${moves} new ${moves === 1 ? 'ply' : 'plies'} played` +
              (lastSan ? ` (last move ${lastSan})` : '')
          );
        }
        if (!game.isPlaying) {
          changes.push(`the game is over: ${game.currentStatus.reason}`);
        }
        if (result.newMessages.length > 0) {
          changes.push(
            `${result.newMessages.length} new player ${result.newMessages.length === 1 ? 'message' : 'messages'}`
          );
        }
        const summary =
          changes.length > 0 ? `New activity: ${changes.join('; ')}.` : 'There is new activity.';
        prefix = game.isPlaying
          ? `${summary} Reply with coach_say, then call wait_for_coach_event again.`
          : `${summary} Reply with coach_say if a final comment helps; the game is over, so no more moves will arrive.`;
      }

      return textResult([prefix, '', formatBrief(result.coach, game)].join('\n'));
    }
  );

  server.registerTool(
    'coach_say',
    {
      title: 'Send a coaching message',
      description:
        'Post a coaching message to the player’s chat bar in the game, optionally tied to a ply ' +
        '(half-move number) you are commenting on. Keep it short and specific to the position.',
      inputSchema: z.object({
        game_id: GAME_ID,
        message: z.string().min(1).max(2_000).describe('The coaching message to show the player.'),
        ply: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Ply the comment refers to; default is a general chat message.'),
        seat_token: SEAT_TOKEN_INPUT
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    ({ game_id, message, ply, seat_token }) => {
      requireCoachSeat(store, game_id, seat_token);
      const state = coach.coachMessage(game_id, message, ply);
      return textResult(
        [
          `Sent to the player as ${state.config.avatar} ${state.config.name}.`,
          '',
          ...transcriptLines(state.messages.slice(-8))
        ].join('\n')
      );
    }
  );
}
