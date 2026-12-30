import { UserError } from '../errors.js';
import type { Game, NoteVisibility } from '../game.js';
import type { ProfileRoutes } from '../profiles/store.js';
import type { Color, PublicProfile } from '../shared/protocol.js';
import type { GameStore } from '../store.js';

/** Resolve a session token or fail with a tool-friendly message. */
export function requireProfile(
  profiles: Readonly<ProfileRoutes> | null,
  token: string | undefined
): PublicProfile {
  if (!profiles) throw new UserError('Accounts are not enabled on this server.');
  if (!token) throw new UserError('Pass a profile_token: the session token from signup or signin.');
  const profile = profiles.profileForToken(token);
  if (!profile) throw new UserError('Invalid session token. Sign in with signin.');
  return profile;
}

/** True when nobody holds a seat, i.e. a hotseat game played by one operator. */
export function isHotseat(game: Game): boolean {
  return game.seats.white.kind === 'open' && game.seats.black.kind === 'open';
}

/**
 * Move notes an agent may read: its own seat's while the game is running, and
 * everyone's once it is over. A hotseat game has a single operator, so its notes
 * are all that operator's own. A viewer with no seat (a spectator) reads none.
 */
export function notesFor(game: Game, viewer: Color | null): NoteVisibility {
  if (!game.isPlaying) return true;
  if (isHotseat(game)) return true;
  return viewer ?? false;
}

/**
 * Resolve the colour a caller is reading as. A seat token proves a seat; a bare
 * `seat` is only trusted while that seat is still open (hotseat), so a spectator
 * cannot name a taken seat to read its notes.
 */
export function viewerSeat(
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

/** Block until the opponent moves, the game ends, or the timeout elapses. */
export function waitForMove(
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
          fail(
            new UserError(
              `Game ${gameId} was deleted while waiting. Call list_active_games to see what is left.`
            )
          );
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
