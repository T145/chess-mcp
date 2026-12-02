import * as z from 'zod/v4';

export const GAME_ID = z.string().min(1).describe('Game id, for example "3f9c2a1b".');

export const SEAT_TOKEN = z
  .string()
  .min(1)
  .optional()
  .describe('Seat token returned by create_game or join_game. Required in seated games.');

export const PROFILE_ID = z.string().min(1).describe('Profile id returned by signup or signin.');

export const PROFILE_TOKEN = z
  .string()
  .min(1)
  .optional()
  .describe(
    'Session token returned by signup or signin. Acts as the seat token in every game ' +
      'this account holds a seat in.'
  );

/** The `seat` input shared by hotseat wait/draw/resign tools. */
export const HOTSEAT_SEAT = z
  .enum(['white', 'black'])
  .optional()
  .describe('Only for hotseat games where no seat token exists.');
