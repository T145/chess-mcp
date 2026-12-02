import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { UserError } from '../../errors.js';
import { formatGameLine } from '../../format.js';
import type { McpContext } from '../context.js';
import { requireProfile } from '../gameHelpers.js';
import { textResult } from '../result.js';
import { PROFILE_ID, PROFILE_TOKEN } from '../schemas.js';

/** Account tools: create / sign in / sign out, and read a profile. */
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
      for (const game of games) lines.push(formatGameLine(game));
      return textResult(lines.join('\n'));
    }
  );
}
