import { describe, expect, it } from 'vitest';

import { PlatformService } from '../src/profiles/platforms.js';
import { ProfileStore } from '../src/profiles/store.js';
import type { FetchLike, FetchResponse } from '../src/shared/fetch.js';
import { GameStore } from '../src/store.js';

function textResponse(text: string, status = 200): FetchResponse {
  return {
    ok: status < 400,
    status,
    body: null,
    headers: { get: () => null },
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    text: () => Promise.resolve(text)
  };
}

function jsonResponse(value: unknown, status = 200): FetchResponse {
  return textResponse(JSON.stringify(value), status);
}

const MATED_PGN = `[Event "Test"]
[Site "https://lichess.org/abcd1234"]
[Date "2026.01.02"]
[White "Alice"]
[Black "DrNykterstein"]
[Result "1-0"]
[UTCDate "2026.01.02"]
[UTCTime "12:00:00"]
[Variant "Standard"]
[ECO "C20"]
[Opening "King's Pawn Game"]
[Termination "Normal"]
[WhiteRatingDiff "+8"]
[BlackRatingDiff "-8"]
[WhiteElo "2301"]
[BlackElo "3196"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;

const SECOND_PGN = `[Event "Test"]
[Site "https://lichess.org/efgh5678"]
[Date "2026.01.03"]
[White "DrNykterstein"]
[Black "Bob"]
[Result "0-1"]
[UTCDate "2026.01.03"]
[UTCTime "12:00:00"]
[Variant "Standard"]
[ECO "D06"]
[WhiteElo "2400"]
[BlackElo "2500"]

1. d4 d5 2. c4 e6 0-1`;

const TIMED_PGN = `[Event "Test"]
[Site "https://lichess.org/timed"]
[Date "2026.01.04"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]
[UTCDate "2026.01.04"]
[UTCTime "12:00:00"]
[Variant "Standard"]
[TimeControl "180+2"]
[Termination "Normal"]
[WhiteElo "2400"]
[BlackElo "2500"]

1. e4 {[%clk 0:02:58]} e5 {[%clk 0:02:56]} 2. Nf3 {[%clk 0:02:57]} Nc6 {[%clk 0:02:55]} 3. Bb5 {[%clk 0:02:56]} 1-0`;

const RESIGNED_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.01.02"]
[White "Alice"]
[Black "Hikaru"]
[Result "0-1"]
[UTCDate "2026.01.02"]
[UTCTime "12:00:00"]
[Variant "Standard"]

1. e4 e5 2. Nf3 Nc6 0-1`;

const CHESSCOM_AVATAR = 'https://images.chesscomfiles.com/uploads/v1/user/15448422.png';

describe('platform account links', { tags: ['unit'] }, () => {
  it('links a Chess.com account with its best played rating and avatar', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    try {
      const fetchImpl: FetchLike = (url) => {
        if (url.endsWith('/stats')) {
          return Promise.resolve(
            jsonResponse({
              chess_blitz: { last: { rating: 3450 }, record: { win: 10, loss: 2, draw: 1 } },
              // A higher rating nobody has played does not outrank the played one.
              chess_bullet: { last: { rating: 3600 }, record: { win: 0, loss: 0, draw: 0 } }
            })
          );
        }
        if (url.includes('/pub/player/')) {
          return Promise.resolve(
            jsonResponse({ username: 'Hikaru', name: 'Hikaru Nakamura', avatar: CHESSCOM_AVATAR })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const linked = await service.link(alice.profile.id, 'chesscom', 'hikaru');

      expect(linked.links).toHaveLength(1);
      expect(linked.links?.[0]).toMatchObject({
        platform: 'chesscom',
        username: 'Hikaru',
        rating: 3450,
        ratingType: 'blitz',
        avatarUrl: CHESSCOM_AVATAR
      });
      // The account has no picture, so the platform avatar is shown.
      expect(linked.imageUrl).toBe(CHESSCOM_AVATAR);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });

  it('links a Lichess account with its strongest played rating', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    try {
      const fetchImpl: FetchLike = (url) => {
        if (url.includes('/api/user/')) {
          if (url.includes('nobody')) return Promise.resolve(jsonResponse({}, 404));
          if (url.includes('newbie')) {
            // Lichess fills every unplayed category with a 1500 default.
            return Promise.resolve(
              jsonResponse({
                username: 'Newbie',
                perfs: { bullet: { games: 0, rating: 1500 } }
              })
            );
          }
          return Promise.resolve(
            jsonResponse({
              username: 'DrNykterstein',
              perfs: {
                bullet: { games: 10, rating: 3263 },
                blitz: { games: 0, rating: 3400 }
              }
            })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const linked = await service.link(alice.profile.id, 'lichess', 'drnykterstein');

      expect(linked.links?.[0]).toMatchObject({
        platform: 'lichess',
        username: 'DrNykterstein',
        rating: 3263,
        ratingType: 'bullet',
        avatarUrl: null
      });

      const unrated = await service.link(alice.profile.id, 'lichess', 'newbie');
      expect(unrated.links?.[0]?.rating).toBeNull();
      expect(unrated.links?.[0]?.ratingType).toBeNull();

      await expect(service.link(alice.profile.id, 'lichess', 'nobody')).rejects.toThrow(
        /not found/iu
      );
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });
});

describe('platform game import', { tags: ['unit'] }, () => {
  it('imports a finished Lichess game once and links the user seat', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    try {
      const fetchImpl: FetchLike = (url) => {
        if (url.includes('/api/games/user/')) {
          return Promise.resolve(
            textResponse(
              `${JSON.stringify({
                id: 'L07dBpjM',
                pgn: MATED_PGN,
                status: 'mate',
                variant: 'standard',
                speed: 'blitz',
                createdAt: 1_767_355_200_000,
                players: {
                  white: { rating: 2300, ratingDiff: 8 },
                  black: { rating: 3195, ratingDiff: -8 }
                }
              })}\n`
            )
          );
        }
        if (url.includes('/api/user/')) {
          return Promise.resolve(
            jsonResponse({
              username: 'DrNykterstein',
              perfs: { bullet: { games: 10, rating: 3263 } }
            })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      await service.link(alice.profile.id, 'lichess', 'DrNykterstein');

      // The selection menu reads the same source and previews the final position.
      const listed = await service.listGames(alice.profile.id, 'lichess', 5);
      expect(listed.username).toBe('DrNykterstein');
      expect(listed.games).toHaveLength(1);
      expect(listed.games[0]).toMatchObject({
        id: 'L07dBpjM',
        platform: 'lichess',
        white: 'Alice',
        black: 'DrNykterstein',
        whiteRating: 2300,
        blackRating: 3195,
        result: '1-0',
        timeClass: 'blitz',
        opening: "King's Pawn Game",
        moveCount: 4,
        termination: 'Checkmate',
        whiteRatingDiff: 8,
        blackRatingDiff: -8,
        url: 'https://lichess.org/L07dBpjM',
        importedGameId: null
      });
      expect(listed.games[0]?.fen).toContain(' b ');

      const summary = await service.importGames(alice.profile.id, 'lichess', 5);
      expect(summary).toMatchObject({ platform: 'lichess', imported: 1, skipped: 0 });
      expect(summary.gameIds).toHaveLength(1);

      const game = store.getPublic(summary.gameIds[0] ?? '');
      expect(game.seats.white.name).toBe('Alice');
      expect(game.seats.black.name).toBe('DrNykterstein');
      expect(game.seats.black.profileId).toBe(alice.profile.id);
      // The platform listing's ratings beat the PGN fallback headers.
      expect(game.seats.white.rating).toBe(2300);
      expect(game.seats.black.rating).toBe(3195);
      expect(game.pgn).toContain('[WhiteElo "2300"]');
      expect(game.pgn).toContain('[BlackElo "3195"]');
      expect(game.status).toMatchObject({ phase: 'checkmate', winner: 'white' });
      expect(game.moves.map((move) => move.san)).toEqual([
        'e4',
        'e5',
        'Qh5',
        'Nc6',
        'Bc4',
        'Nf6',
        'Qxf7#'
      ]);

      // Once saved, the candidate is marked with the local game it became.
      const after = await service.listGames(alice.profile.id, 'lichess', 5);
      expect(after.games[0]?.importedGameId).toBe(game.id);

      // A second import finds the same finished game and does not duplicate it.
      const again = await service.importGames(alice.profile.id, 'lichess', 5);
      expect(again).toMatchObject({ imported: 0, skipped: 1 });
      expect(store.list()).toHaveLength(1);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });

  it('caps a Lichess listing at the requested count', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    try {
      const fetchImpl: FetchLike = (url) => {
        if (url.includes('/api/games/user/')) {
          const lines = [
            { id: 'g1', pgn: MATED_PGN, status: 'mate', variant: 'standard', speed: 'blitz' },
            { id: 'g2', pgn: SECOND_PGN, status: 'resign', variant: 'standard', speed: 'rapid' },
            { id: 'g3', pgn: RESIGNED_PGN, status: 'resign', variant: 'standard', speed: 'bullet' }
          ];
          return Promise.resolve(
            textResponse(`${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
          );
        }
        if (url.includes('/api/user/')) {
          return Promise.resolve(
            jsonResponse({
              username: 'DrNykterstein',
              perfs: { bullet: { games: 10, rating: 3263 } }
            })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      await service.link(alice.profile.id, 'lichess', 'DrNykterstein');

      // The server may stream more games than were asked for, so the reader stops at the count.
      const listed = await service.listGames(alice.profile.id, 'lichess', 2);
      expect(listed.games.map((game) => game.id)).toEqual(['g1', 'g2']);
      // Without an Opening header the ECO code still labels the game.
      expect(listed.games[1]?.opening).toBe('ECO D06');
      expect(listed.games[1]?.termination).toBe('Resignation');
      // With no platform ratings in the payload, the PGN Elo headers stand in.
      expect(listed.games[1]?.whiteRating).toBe(2400);
      expect(listed.games[1]?.blackRating).toBe(2500);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });

  it('imports only the selected games from a candidate list', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    try {
      const fetchImpl: FetchLike = (url) => {
        if (url.includes('/api/games/user/')) {
          const lines = [
            {
              id: 'g1',
              pgn: MATED_PGN,
              status: 'mate',
              variant: 'standard',
              speed: 'blitz',
              createdAt: 1_767_355_200_000
            },
            {
              id: 'g2',
              pgn: SECOND_PGN,
              status: 'resign',
              variant: 'standard',
              speed: 'rapid',
              createdAt: 1_767_442_800_000
            }
          ];
          return Promise.resolve(
            textResponse(`${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
          );
        }
        if (url.includes('/api/user/')) {
          return Promise.resolve(
            jsonResponse({
              username: 'DrNykterstein',
              perfs: { bullet: { games: 10, rating: 3263 } }
            })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      await service.link(alice.profile.id, 'lichess', 'DrNykterstein');

      const listed = await service.listGames(alice.profile.id, 'lichess', 10);
      expect(listed.games.map((game) => game.id)).toEqual(['g1', 'g2']);

      const selected = await service.importGames(alice.profile.id, 'lichess', 10, ['g2']);
      expect(selected).toMatchObject({ imported: 1, skipped: 0 });
      expect(store.list()).toHaveLength(1);
      const saved = store.getPublic(selected.gameIds[0] ?? '');
      expect(saved.seats.white.name).toBe('DrNykterstein');
      expect(saved.seats.black.name).toBe('Bob');
      expect(saved.seats.white.rating).toBe(2400);
      expect(saved.seats.black.rating).toBe(2500);
      expect(saved.status).toMatchObject({ phase: 'resigned', winner: 'black' });

      // A selection mixing one new game with one already saved imports just the new one.
      const mixed = await service.importGames(alice.profile.id, 'lichess', 10, ['g1', 'g2']);
      expect(mixed).toMatchObject({ imported: 1, skipped: 1 });
      expect(store.list()).toHaveLength(2);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });

  it('imports a Chess.com archive game with its recorded result', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    const january = 'https://api.chess.com/pub/player/hikaru/games/2026/01';
    try {
      const fetchImpl: FetchLike = (url) => {
        if (url.toLowerCase().endsWith('/games/archives')) {
          return Promise.resolve(jsonResponse({ archives: [january] }));
        }
        if (url.toLowerCase().endsWith('/games/2026/01')) {
          return Promise.resolve(
            jsonResponse({
              games: [
                {
                  rules: 'chess',
                  pgn: RESIGNED_PGN,
                  end_time: 1_767_355_200,
                  url: 'https://www.chess.com/game/live/1',
                  white: { rating: 2800, result: 'resigned' },
                  black: { rating: 2900, result: 'win' }
                },
                // Unsupported variants are ignored by the archive reader.
                { rules: 'chess960', pgn: RESIGNED_PGN, end_time: 1_767_355_200 }
              ]
            })
          );
        }
        if (url.endsWith('/stats')) return Promise.resolve(jsonResponse({}));
        if (url.includes('/pub/player/')) {
          return Promise.resolve(jsonResponse({ username: 'Hikaru', avatar: CHESSCOM_AVATAR }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      await service.link(alice.profile.id, 'chesscom', 'hikaru');

      const listed = await service.listGames(alice.profile.id, 'chesscom', 5);
      expect(listed.games[0]).toMatchObject({
        white: 'Alice',
        black: 'Hikaru',
        whiteRating: 2800,
        blackRating: 2900,
        whiteAvatarUrl: CHESSCOM_AVATAR,
        blackAvatarUrl: CHESSCOM_AVATAR,
        moveCount: 2,
        termination: 'Resignation',
        whiteRatingDiff: null,
        blackRatingDiff: null,
        url: 'https://www.chess.com/game/live/1'
      });

      const summary = await service.importGames(alice.profile.id, 'chesscom', 5);
      expect(summary).toMatchObject({ platform: 'chesscom', imported: 1, skipped: 0 });

      const game = store.getPublic(summary.gameIds[0] ?? '');
      expect(game.seats.black.name).toBe('Hikaru');
      expect(game.seats.black.profileId).toBe(alice.profile.id);
      expect(game.seats.white.rating).toBe(2800);
      expect(game.seats.black.rating).toBe(2900);
      expect(game.pgn).toContain('[WhiteElo "2800"]');
      expect(game.pgn).toContain('[BlackElo "2900"]');
      // RESIGNED_PGN has no TimeControl or clock comments, so it stays untimed.
      expect(game.clock).toBeNull();
      expect(game.status).toMatchObject({ phase: 'resigned', winner: 'black' });
      expect(game.moves.map((move) => move.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });

  it('imports PGN time controls and per-move clocks for timed games', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    const requested: string[] = [];
    try {
      const fetchImpl: FetchLike = (url) => {
        requested.push(url);
        if (url.includes('/api/games/user/')) {
          return Promise.resolve(
            textResponse(
              `${JSON.stringify({
                id: 'timed1',
                pgn: TIMED_PGN,
                status: 'resign',
                variant: 'standard',
                speed: 'blitz',
                createdAt: 1_767_528_000_000
              })}\n`
            )
          );
        }
        if (url.includes('/api/user/')) {
          return Promise.resolve(
            jsonResponse({
              username: 'DrNykterstein',
              perfs: { blitz: { games: 10, rating: 3000 } }
            })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      await service.link(alice.profile.id, 'lichess', 'DrNykterstein');

      const summary = await service.importGames(alice.profile.id, 'lichess', 5);
      expect(summary.imported).toBe(1);
      expect(requested.some((url) => url.includes('clocks=true'))).toBe(true);

      const game = store.getPublic(summary.gameIds[0] ?? '');
      expect(game.seats.white.rating).toBe(2400);
      expect(game.seats.black.rating).toBe(2500);
      expect(game.clock).toMatchObject({
        category: 'blitz',
        label: '3 + 2',
        baseMs: 180_000,
        incrementMs: 2_000,
        whiteMs: 176_000,
        blackMs: 175_000,
        turn: 'black',
        turnStartedAt: null
      });
      expect(game.moves.map((move) => move.clocks)).toEqual([
        { whiteMs: 178_000, blackMs: 180_000 },
        { whiteMs: 178_000, blackMs: 176_000 },
        { whiteMs: 177_000, blackMs: 176_000 },
        { whiteMs: 177_000, blackMs: 175_000 },
        { whiteMs: 176_000, blackMs: 175_000 }
      ]);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });

  it('refreshes a legacy imported game with ratings and clocks from its platform listing', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    const requested: string[] = [];
    try {
      const fetchImpl: FetchLike = (url) => {
        requested.push(url);
        if (url.includes('/api/games/user/')) {
          return Promise.resolve(
            textResponse(
              `${JSON.stringify({
                id: 'timed1',
                pgn: TIMED_PGN,
                status: 'resign',
                variant: 'standard',
                speed: 'blitz',
                createdAt: 1_767_528_000_000
              })}\n`
            )
          );
        }
        if (url.includes('/api/user/')) {
          return Promise.resolve(
            jsonResponse({
              username: 'Alice',
              perfs: { blitz: { games: 10, rating: 2400 } }
            })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      await service.link(alice.profile.id, 'lichess', 'Alice');

      // Saved before ratings and clocks were captured on import.
      const legacy = store.importGame({
        white: 'Alice',
        black: 'Bob',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
        result: '1-0',
        profileId: alice.profile.id,
        profileColor: 'white'
      });
      const gameId = legacy?.id ?? '';
      expect(legacy?.seats.white.rating).toBeUndefined();
      expect(legacy?.clock).toBeNull();
      requested.length = 0;

      const events: string[] = [];
      const unsubscribe = store.subscribe((event) => {
        if (event.type === 'game') events.push(event.game.id);
      });
      const refreshed = await service.refreshGameMetadata(gameId);
      unsubscribe();

      expect(refreshed?.seats.white.rating).toBe(2400);
      expect(refreshed?.seats.black.rating).toBe(2500);
      expect(refreshed?.clock).toMatchObject({
        category: 'blitz',
        whiteMs: 176_000,
        blackMs: 175_000,
        turnStartedAt: null
      });
      expect(refreshed?.moves.map((move) => move.clocks)).toEqual([
        { whiteMs: 178_000, blackMs: 180_000 },
        { whiteMs: 178_000, blackMs: 176_000 },
        { whiteMs: 177_000, blackMs: 176_000 },
        { whiteMs: 177_000, blackMs: 175_000 },
        { whiteMs: 176_000, blackMs: 175_000 }
      ]);
      expect(events).toContain(gameId);

      // Once refreshed, the game is complete and the platform stays untouched.
      const calls = requested.length;
      expect(await service.refreshGameMetadata(gameId)).toBeNull();
      expect(requested).toHaveLength(calls);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });

  it('skips metadata refresh for local games seated with tokens', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    let calls = 0;
    try {
      const service = new PlatformService({
        profiles,
        store,
        fetchImpl: () => {
          calls += 1;
          return Promise.resolve(jsonResponse({}, 404));
        }
      });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      const created = store.create({
        as: 'white',
        name: 'Alice',
        kind: 'human',
        profileId: alice.profile.id
      });
      store.join(created.game.id, 'black', 'Bob', 'human');
      store.move(created.game.id, 'e4', created.token ?? '');
      store.resign(created.game.id, created.token ?? undefined);

      expect(await service.refreshGameMetadata(created.game.id)).toBeNull();
      expect(calls).toBe(0);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });

  it('resolves Chess.com player avatars once per player and caches them', async () => {
    const profiles = new ProfileStore();
    const store = new GameStore({ profiles, autoTick: false });
    const january = 'https://api.chess.com/pub/player/hikaru/games/2026/01';
    const playerCalls: string[] = [];
    try {
      const fetchImpl: FetchLike = (url) => {
        if (url.toLowerCase().endsWith('/games/archives')) {
          return Promise.resolve(jsonResponse({ archives: [january] }));
        }
        if (url.toLowerCase().endsWith('/games/2026/01')) {
          return Promise.resolve(
            jsonResponse({
              games: [{ rules: 'chess', pgn: RESIGNED_PGN, end_time: 1_767_355_200 }]
            })
          );
        }
        if (url.endsWith('/stats')) return Promise.resolve(jsonResponse({}));
        if (url.includes('/pub/player/')) {
          playerCalls.push(url);
          if (url.endsWith('/Alice')) {
            return Promise.resolve(jsonResponse({ username: 'Alice', avatar: CHESSCOM_AVATAR }));
          }
          if (url.toLowerCase().endsWith('/hikaru')) {
            // The linked player has no avatar of their own.
            return Promise.resolve(jsonResponse({ username: 'Hikaru' }));
          }
          return Promise.resolve(jsonResponse({}, 404));
        }
        return Promise.resolve(jsonResponse({}, 404));
      };

      const service = new PlatformService({ profiles, store, fetchImpl });
      const alice = profiles.signup({ username: 'alice', password: 'correct horse' });
      await service.link(alice.profile.id, 'chesscom', 'hikaru');
      playerCalls.length = 0;

      const listed = await service.listGames(alice.profile.id, 'chesscom', 5);
      expect(listed.games[0]).toMatchObject({
        whiteAvatarUrl: CHESSCOM_AVATAR,
        blackAvatarUrl: null
      });
      // Only the opponent needed a lookup; the linked player came from the link cache.
      expect(playerCalls).toEqual(['https://api.chess.com/pub/player/Alice']);

      // A second listing reuses both cached answers.
      await service.listGames(alice.profile.id, 'chesscom', 5);
      expect(playerCalls).toHaveLength(1);
    } finally {
      store.dispose();
      profiles.dispose();
    }
  });
});
