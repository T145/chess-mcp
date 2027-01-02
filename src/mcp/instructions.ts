/** Sent to every client in the MCP initialize handshake, ahead of the tool list. */
export const GAME_INSTRUCTIONS =
  'create_game and join_game hand you a seat token, and that token is your seat: pass it as ' +
  'seat_token to make_move, draw, resign, wait_for_move, and get_game. A session token from ' +
  'signup or signin is an account, not a seat: pass it as profile_token to create_game or ' +
  'join_game, and it then works as a seat_token in every game that account holds. Play by ' +
  'looping wait_for_move then make_move until the game ends; make_move enforces turn and token. ' +
  'as="none" opens a hotseat game with no seats, so it cannot seat a bot. review_game scores a ' +
  'finished game only, never a live position. To coach a live game for the player, attach with ' +
  'coach_game, wait for a player message or move with wait_for_coach_event, and reply with ' +
  'coach_say.';
