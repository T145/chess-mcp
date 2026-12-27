import { Chess } from 'chess.js';

import { remainingMs } from '../../../src/shared/timeControl';
import type { Color, DrawAction, PublicGame } from '../../../src/shared/protocol';
import { getIdentity, type PlayerIdentity } from './player';
import type { StoredAccount } from './account';

/** FEN at a given ply of a game (0 = start, length = current position). */
export function fenAtPly(game: Readonly<PublicGame>, ply: number): string {
  if (ply <= 0) return new Chess(game.initialFen).fen();
  if (ply >= game.moves.length) return game.fen;
  const chess = new Chess(game.initialFen);
  for (let index = 0; index < ply; index += 1) {
    const move = game.moves[index];
    if (!move) break;
    chess.move(move.san);
  }
  return chess.fen();
}

export function opposite(color: Color): Color {
  return color === 'white' ? 'black' : 'white';
}

/** The seat a hotseat draw action applies to, or undefined for a seated game. */
export function drawSeatFor(
  turn: Color,
  drawOffer: Color | null,
  hotseat: boolean,
  action: DrawAction
): Color | undefined {
  if (!hotseat) return undefined;
  if (action === 'offer') return turn;
  return drawOffer ? opposite(drawOffer) : undefined;
}

export function statusHint(
  game: Readonly<PublicGame>,
  hotseat: boolean,
  canMove: boolean,
  result: string | null,
  isSpectator: boolean
): string {
  if (game.status.phase !== 'playing') return result ?? 'Game over';
  if (hotseat) return 'Hotseat: move either side';
  if (isSpectator) return 'Spectating live';
  return canMove ? 'Your move' : 'Waiting for the opponent';
}

/**
 * Resolve this browser's seat in a game. The per-game identity saved at
 * create/join time wins; otherwise the signed-in account matches the seat's
 * profileId. An empty token tells the API to use the session cookie.
 */
export function seatIdentity(
  game: Readonly<PublicGame>,
  gameId: string,
  account: StoredAccount | null
): PlayerIdentity | null {
  const stored = getIdentity(gameId);
  if (stored) return stored;

  if (!account) return null;
  if (game.seats.white.profileId === account.id) return { seat: 'white', token: '' };
  if (game.seats.black.profileId === account.id) return { seat: 'black', token: '' };
  return null;
}

/**
 * Clock to show for a seat: the live countdown while playing, or the bank the
 * server recorded after the reviewed move. A move saved before clocks were
 * recorded falls back to the live countdown rather than showing nothing.
 */
export function clockMsFor(
  game: Readonly<PublicGame>,
  color: Color,
  now: number,
  reviewing: boolean,
  selectedPly: number | null
): number | null {
  const gameClock = game.clock;
  if (!gameClock) return null;
  if (!reviewing || selectedPly === null) return remainingMs(gameClock, color, now);
  if (selectedPly === 0) return gameClock.baseMs;
  const snapshot = game.moves[selectedPly - 1]?.clocks;
  if (!snapshot) return remainingMs(gameClock, color, now);
  return color === 'white' ? snapshot.whiteMs : snapshot.blackMs;
}

/**
 * Time spent on each move, derived from the remaining-time snapshots: a
 * player's clock starts at the base time, so the move took the previous bank
 * plus the increment minus the bank recorded after the move. Capped (daily)
 * clocks and moves without snapshots report null.
 */
export function moveDurations(game: Readonly<PublicGame>): (number | null)[] {
  const clock = game.clock;
  if (!clock || clock.bankCapMs !== undefined) return game.moves.map(() => null);
  const banks: Record<Color, number> = { white: clock.baseMs, black: clock.baseMs };
  return game.moves.map((move) => {
    const clocks = move.clocks;
    if (!clocks) return null;
    const after = move.color === 'white' ? clocks.whiteMs : clocks.blackMs;
    const spent = Math.max(0, banks[move.color] + clock.incrementMs - after);
    banks[move.color] = after;
    return spent;
  });
}
