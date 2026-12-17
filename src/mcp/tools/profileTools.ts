import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { UserError } from '../../errors.js';
import { formatGameLine } from '../../format.js';
import { CHESS_PLATFORMS, PLATFORM_LABELS } from '../../shared/platforms.js';
import type { McpContext } from '../context.js';
import { requireProfile } from '../gameHelpers.js';
import { textResult } from '../result.js';
import { PROFILE_ID, PROFILE_TOKEN } from '../schemas.js';

const PLATFORM_INPUT = z.enum(CHESS_PLATFORMS).describe('Platform: chesscom or lichess.');

/** Account tools: create / sign in / sign out, read and enrich a profile. */
export function registerProfileTools(server: McpServer, ctx: Readonly<McpContext>): void {
  const { profiles, store } = ctx;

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
      return textResult(
        [
          `Created account @${auth.profile.username ?? username} (${auth.profile.name}).`,
          `Profile id: ${auth.profile.id}`,
          '',
          `Session token: ${auth.sessionToken}`,
          'Keep this token secret. It is the seat token for every game this account plays,',
          'and it survives a server restart. Call signin again if you lose it.'
        ].join('\n')
      );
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
      return textResult(
        [
          `Signed in as @${auth.profile.username ?? username} (${auth.profile.name}).`,
          `Profile id: ${auth.profile.id}`,
          '',
          `Session token: ${auth.sessionToken}`,
          'Keep this token secret and pass it as seat_token or profile_token.'
        ].join('\n')
      );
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
      return textResult('Signed out.');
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
      for (const link of profile.links ?? []) {
        const rating =
          link.rating === null ? 'unrated' : `${link.rating} ${link.ratingType ?? 'rating'}`;
        lines.push(`Linked ${link.platform}: @${link.username} (${rating})`);
      }
      for (const game of games) lines.push(formatGameLine(game));
      return textResult(lines.join('\n'));
    }
  );

  server.registerTool(
    'link_platform_account',
    {
      title: 'Link a Chess.com or Lichess account',
      description:
        'Read the public rating and avatar for a Chess.com or Lichess username and attach ' +
        'them to your profile. The rating is shown beside the username, and the platform ' +
        'picture is used when the profile has none of its own.',
      inputSchema: z.object({
        profile_token: PROFILE_TOKEN,
        platform: PLATFORM_INPUT,
        username: z.string().min(1).max(50).describe('Username on the platform.')
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    async ({ profile_token, platform, username }) => {
      if (!ctx.platforms) throw new UserError('Account linking is not enabled on this server.');
      const profile = requireProfile(profiles, profile_token);
      const linked = await ctx.platforms.link(profile.id, platform, username);
      const link = linked.links?.find((entry) => entry.platform === platform);
      if (!link) throw new UserError(`Could not link the ${PLATFORM_LABELS[platform]} account.`);

      return textResult(
        [
          `Linked ${PLATFORM_LABELS[platform]} @${link.username}.`,
          link.rating === null
            ? 'Rating: unrated.'
            : `Rating: ${link.rating} (${link.ratingType ?? 'rating'}).`,
          link.avatarUrl === null
            ? 'The platform does not publish a profile picture.'
            : `Profile picture: ${link.avatarUrl}`,
          '',
          'Call import_platform_games to bring recent finished games into the lobby.'
        ].join('\n')
      );
    }
  );

  server.registerTool(
    'unlink_platform_account',
    {
      title: 'Unlink a Chess.com or Lichess account',
      description: 'Remove a linked platform account and its fallback profile picture.',
      inputSchema: z.object({
        profile_token: PROFILE_TOKEN,
        platform: PLATFORM_INPUT
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    ({ profile_token, platform }) => {
      if (!ctx.platforms) throw new UserError('Account linking is not enabled on this server.');
      const profile = requireProfile(profiles, profile_token);
      const next = ctx.platforms.unlink(profile.id, platform);
      const remaining = next.links?.length ?? 0;
      return textResult(
        `Unlinked ${PLATFORM_LABELS[platform]}. ${remaining} linked account(s) remain.`
      );
    }
  );

  server.registerTool(
    'list_platform_games',
    {
      title: 'List finished games on a linked account',
      description:
        'List recent finished Chess.com or Lichess games with their platform ids, combatants, ' +
        'ratings, and results. Pass selected ids to import_platform_games, or import the ' +
        'newest games directly.',
      inputSchema: z.object({
        profile_token: PROFILE_TOKEN,
        platform: PLATFORM_INPUT,
        count: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe('How many recent games to list (default 10, maximum 50).')
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    },
    async ({ profile_token, platform, count }) => {
      if (!ctx.platforms) throw new UserError('Game import is not enabled on this server.');
      const profile = requireProfile(profiles, profile_token);
      const list = await ctx.platforms.listGames(profile.id, platform, count ?? 10);
      if (list.games.length === 0) {
        return textResult(`No finished ${PLATFORM_LABELS[platform]} games were found.`);
      }

      const lines = [
        `${list.games.length} recent ${PLATFORM_LABELS[platform]} games for @${list.username}:`
      ];
      for (const game of list.games) {
        const white =
          game.whiteRating === null ? game.white : `${game.white} (${game.whiteRating})`;
        const black =
          game.blackRating === null ? game.black : `${game.black} (${game.blackRating})`;
        const date =
          game.playedAt === null
            ? 'unknown date'
            : new Date(game.playedAt).toISOString().slice(0, 10);
        const state =
          game.importedGameId === null ? '' : ` · already local as ${game.importedGameId}`;
        lines.push(
          `${game.id} · ${white} vs ${black} · ${game.result} · ${game.timeClass ?? 'game'} · ${date}${state}`
        );
      }
      return textResult(lines.join('\n'));
    }
  );

  server.registerTool(
    'import_platform_games',
    {
      title: 'Import finished games from a linked account',
      description:
        'Import recent finished Chess.com or Lichess games into the local store, where they ' +
        'can be reviewed like local games. Link the account first with link_platform_account.',
      inputSchema: z.object({
        profile_token: PROFILE_TOKEN,
        platform: PLATFORM_INPUT,
        count: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe('How many recent games to import (default 10, maximum 50).'),
        games: z
          .array(z.string().min(1).max(100))
          .min(1)
          .max(50)
          .optional()
          .describe(
            'Specific platform game ids from list_platform_games; omit for the newest games.'
          )
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async ({ profile_token, platform, count, games }) => {
      if (!ctx.platforms) throw new UserError('Game import is not enabled on this server.');
      const profile = requireProfile(profiles, profile_token);
      const summary = await ctx.platforms.importGames(profile.id, platform, count ?? 10, games);

      const lines = [
        `Imported ${summary.imported} ${PLATFORM_LABELS[platform]} games.`,
        summary.skipped > 0
          ? `${summary.skipped} were already saved locally or used an unsupported variant.`
          : '',
        summary.gameIds.length > 0 ? `Game ids: ${summary.gameIds.join(', ')}` : ''
      ];
      return textResult(lines.filter((line) => line.length > 0).join('\n'));
    }
  );
}
