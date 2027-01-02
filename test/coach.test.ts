import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { CoachService } from '../src/coach/service.js';
import { GameStore } from '../src/store.js';
import {
  cleanCoachAvatar,
  cleanCoachMessage,
  COACH_PERSONALITIES,
  DEFAULT_COACH_PERSONALITY,
  findCoachPersonality,
  resolveCoachProfile
} from '../src/shared/coach.js';

const createdDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-coach-'));
  createdDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function gameStore(): { store: GameStore; id: string; whiteToken: string; blackToken: string } {
  const store = new GameStore();
  const white = store.create({ as: 'white', name: 'Alice', kind: 'human' });
  const joined = store.join(white.game.id, 'black', 'Bob', 'human');
  return {
    store,
    id: white.game.id,
    whiteToken: white.token ?? '',
    blackToken: joined.token
  };
}

describe('coach personalities and message validation', { tags: ['unit'] }, () => {
  it('ships several distinct presets with real coaching prompts', () => {
    expect(COACH_PERSONALITIES.length).toBeGreaterThanOrEqual(4);
    expect(new Set(COACH_PERSONALITIES.map((entry) => entry.id)).size).toBe(
      COACH_PERSONALITIES.length
    );
    for (const personality of COACH_PERSONALITIES) {
      expect(personality.name.trim().length).toBeGreaterThan(0);
      expect(personality.avatar.trim().length).toBeGreaterThan(0);
      expect(personality.tagline.trim().length).toBeGreaterThan(0);
      expect(personality.systemPrompt.length).toBeGreaterThan(80);
      expect(findCoachPersonality(personality.id)).toEqual(personality);
    }
    expect(findCoachPersonality('missing')).toBeNull();
    expect(findCoachPersonality(DEFAULT_COACH_PERSONALITY.id)).toEqual(DEFAULT_COACH_PERSONALITY);
  });

  it('resolves a preset with optional overrides and a custom personality', () => {
    const preset = resolveCoachProfile({ personalityId: 'tactics-coach' });
    expect(preset).toMatchObject({
      personalityId: 'tactics-coach',
      name: 'Tactics Tony',
      avatar: '⚔️',
      tagline: 'Checks, captures, threats'
    });
    expect(preset.systemPrompt).toContain('checks, captures, and threats');

    const overridden = resolveCoachProfile({
      personalityId: 'club-coach',
      name: '  Coach Jo  ',
      avatar: '♞',
      systemPrompt: 'Keep it short.'
    });
    expect(overridden).toMatchObject({
      personalityId: 'club-coach',
      name: 'Coach Jo',
      avatar: '♞',
      systemPrompt: 'Keep it short.'
    });

    const custom = resolveCoachProfile({ name: 'My Coach', systemPrompt: 'Be direct.' });
    expect(custom).toMatchObject({
      personalityId: null,
      name: 'My Coach',
      avatar: '🎓',
      tagline: 'Custom coach',
      systemPrompt: 'Be direct.'
    });
  });

  it('refuses unknown presets and incomplete custom coaches', () => {
    expect(() => resolveCoachProfile({ personalityId: 'nobody' })).toThrow(
      /Unknown coach personality "nobody"/u
    );
    expect(() => resolveCoachProfile({ name: 'Only A Name' })).toThrow(
      /custom coach both a name and a systemPrompt/u
    );
    expect(() => resolveCoachProfile({})).toThrow(/personality id/u);
    expect(() => resolveCoachProfile({ name: 'C', systemPrompt: '   ' })).toThrow(/system prompt/u);
    expect(() => resolveCoachProfile({ name: '', systemPrompt: 'Prompt' })).toThrow(/coach name/u);
  });

  it('checks avatars and messages', () => {
    expect(cleanCoachAvatar('♞')).toBe('♞');
    expect(cleanCoachAvatar('https://example.com/coach.png')).toBe('https://example.com/coach.png');
    expect(cleanCoachAvatar('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(() => cleanCoachAvatar('two words')).toThrow(/single emoji/u);
    expect(() => cleanCoachAvatar('ftp://example.com/coach.png')).toThrow(/avatar/u);
    expect(() => cleanCoachAvatar('   ')).toThrow(/avatar/u);

    expect(cleanCoachMessage('  Look at the fork.  ')).toBe('Look at the fork.');
    expect(() => cleanCoachMessage('   ')).toThrow(/message/u);
    expect(() => cleanCoachMessage('x'.repeat(2_001))).toThrow(/2000/u);
  });
});

describe('CoachService', { tags: ['unit'] }, () => {
  it('attaches, updates, and detaches coaches while keeping the transcript', () => {
    const { store, id } = gameStore();
    const coach = new CoachService({ store });
    const events: Array<string> = [];
    const unsubscribe = coach.subscribe((event) => {
      events.push(
        event.coach === null ? `${event.gameId}:null` : `${event.gameId}:${event.coach.config.name}`
      );
    });

    expect(coach.state(id)).toBeNull();
    const attached = coach.attach(id, { personalityId: 'club-coach' });
    expect(attached.gameId).toBe(id);
    expect(attached.config.name).toBe('Coach Sam');
    expect(attached.config.personalityId).toBe('club-coach');
    expect(attached.messages).toEqual([]);

    coach.playerMessage(id, 'How should I start?');
    const updated = coach.attach(id, { personalityId: 'tactics-coach' });
    expect(updated.config.name).toBe('Tactics Tony');
    expect(updated.config.attachedAt).toBe(attached.config.attachedAt);
    expect(updated.messages).toHaveLength(1);

    coach.detach(id);
    expect(coach.state(id)).toBeNull();
    unsubscribe();
    expect(events).toEqual([
      `${id}:Coach Sam`,
      `${id}:Coach Sam`,
      `${id}:Tactics Tony`,
      `${id}:null`
    ]);
    expect(() => coach.attach('deadbeef', { personalityId: 'club-coach' })).toThrow(/not found/iu);
    coach.dispose();
    store.dispose();
  });

  it('records player and coach messages with ids, plies, and ordering', () => {
    const { store, id, whiteToken } = gameStore();
    const coach = new CoachService({ store });
    expect(() => coach.playerMessage(id, 'Hello?')).toThrow(/No coach is attached/u);

    coach.attach(id, { personalityId: 'openings-coach' });
    const afterPlayer = coach.playerMessage(id, '  Was e4 good?  ');
    expect(afterPlayer.messages).toHaveLength(1);
    expect(afterPlayer.messages[0]).toMatchObject({
      role: 'player',
      text: 'Was e4 good?',
      ply: 0
    });

    store.move(id, 'e4', whiteToken);
    const afterCoach = coach.coachMessage(id, 'Yes, it takes the centre.', 1);
    expect(afterCoach.messages).toHaveLength(2);
    expect(afterCoach.messages[1]).toMatchObject({
      role: 'coach',
      text: 'Yes, it takes the centre.',
      ply: 1
    });
    expect(afterCoach.messages[0]?.id).not.toBe(afterCoach.messages[1]?.id);
    expect(afterCoach.messages[0]?.createdAt).toBeTypeOf('number');

    expect(() => coach.coachMessage(id, 'Too late', 2)).toThrow(/between 0 and 1/u);
    expect(() => coach.coachMessage(id, 'Negative', -1)).toThrow(/between 0 and 1/u);
    expect(coach.coachMessage(id, 'General remark', null).messages.at(-1)?.ply).toBeNull();
    coach.dispose();
    store.dispose();
  });

  it('waits for a player message or a move, and times out', async () => {
    const { store, id, whiteToken } = gameStore();
    const coach = new CoachService({ store });
    coach.attach(id, { personalityId: 'club-coach' });

    // Already new: a message exists after the marker.
    const first = coach.playerMessage(id, 'Opening question?');
    const marker = first.messages[0]?.id ?? '';
    const replayed = await coach.waitForEvent(id, {
      sincePly: 0,
      sinceMessageId: 'missing-id',
      timeoutSeconds: 1
    });
    expect(replayed.timedOut).toBe(false);
    expect(replayed.newMessages.map((message) => message.text)).toEqual(['Opening question?']);

    // Wait for a chat message that arrives later.
    const waitingForChat = coach.waitForEvent(id, {
      sincePly: 0,
      sinceMessageId: marker,
      timeoutSeconds: 2
    });
    coach.playerMessage(id, 'And then?');
    const chatResult = await waitingForChat;
    expect(chatResult.timedOut).toBe(false);
    expect(chatResult.newMessages.map((message) => message.text)).toEqual(['And then?']);
    expect(chatResult.coach.messages).toHaveLength(2);

    // Wait for a move that arrives later.
    const waitingForMove = coach.waitForEvent(id, {
      sincePly: 0,
      sinceMessageId: chatResult.coach.messages.at(-1)?.id,
      timeoutSeconds: 2
    });
    store.move(id, 'e4', whiteToken);
    const moveResult = await waitingForMove;
    expect(moveResult.timedOut).toBe(false);
    expect(moveResult.game.moveCount).toBe(1);
    expect(moveResult.newMessages).toEqual([]);

    // Nothing happens: the wait times out with the current brief.
    const timedOut = await coach.waitForEvent(id, {
      sincePly: 1,
      sinceMessageId: moveResult.coach.messages.at(-1)?.id,
      timeoutSeconds: 0.02
    });
    expect(timedOut.timedOut).toBe(true);
    expect(timedOut.coach.messages).toHaveLength(2);
    coach.dispose();
    store.dispose();
  });

  it('wakes on the first new message when no message id is passed', async () => {
    const { store, id } = gameStore();
    const coach = new CoachService({ store });
    coach.attach(id, { personalityId: 'club-coach' });

    const waiting = coach.waitForEvent(id, { sincePly: 0, timeoutSeconds: 2 });
    coach.playerMessage(id, 'First question');
    const result = await waiting;
    expect(result.timedOut).toBe(false);
    expect(result.newMessages.map((message) => message.text)).toEqual(['First question']);

    coach.dispose();
    store.dispose();
  });

  it('keeps waiting on a finished game instead of returning at once', async () => {
    const { store, id, whiteToken } = gameStore();
    const coach = new CoachService({ store });
    coach.attach(id, { personalityId: 'club-coach' });
    store.resign(id, whiteToken);

    const started = Date.now();
    const waiting = coach.waitForEvent(id, { sincePly: 0, timeoutSeconds: 0.05 });
    coach.playerMessage(id, 'Post-game question');
    const result = await waiting;
    expect(result.timedOut).toBe(false);
    expect(result.newMessages.map((message) => message.text)).toEqual(['Post-game question']);
    expect(Date.now() - started).toBeLessThan(1_000);

    // With no new chat, a finished game times out rather than waking at once.
    const quiet = await coach.waitForEvent(id, { sincePly: 0, timeoutSeconds: 0.02 });
    expect(quiet.timedOut).toBe(true);

    coach.dispose();
    store.dispose();
  });

  it('fails a wait when the coach is removed', async () => {
    const { store, id } = gameStore();
    const coach = new CoachService({ store });
    coach.attach(id, { personalityId: 'club-coach' });
    const waiting = coach.waitForEvent(id, { sincePly: 0, timeoutSeconds: 2 });
    coach.detach(id);
    await expect(waiting).rejects.toThrow(/removed from game/u);
    await expect(coach.waitForEvent(id, { sincePly: 0, timeoutSeconds: 1 })).rejects.toThrow(
      /No coach is attached/u
    );
    coach.dispose();
    store.dispose();
  });

  it('persists attached coaches and transcripts across a reopen', () => {
    const dataDir = tempDir();
    const firstStore = new GameStore({ dataDir });
    const created = firstStore.create({ as: 'white', name: 'Alice', kind: 'human' });
    const firstCoach = new CoachService({ store: firstStore, dataDir });
    firstCoach.attach(created.game.id, { personalityId: 'endgame-coach' });
    firstCoach.playerMessage(created.game.id, 'Is this drawn?');
    firstCoach.coachMessage(created.game.id, 'Mind the opposition.', 0);
    firstCoach.dispose();
    firstStore.dispose();

    const secondStore = new GameStore({ dataDir });
    const secondCoach = new CoachService({ store: secondStore, dataDir });
    const restored = secondCoach.state(created.game.id);
    expect(restored?.config.name).toBe('Endgame Ed');
    expect(restored?.messages.map((message) => message.text)).toEqual([
      'Is this drawn?',
      'Mind the opposition.'
    ]);

    secondCoach.detach(created.game.id);
    secondCoach.dispose();
    secondStore.dispose();

    const thirdStore = new GameStore({ dataDir });
    const thirdCoach = new CoachService({ store: thirdStore, dataDir });
    expect(thirdCoach.state(created.game.id)).toBeNull();
    thirdCoach.dispose();
    thirdStore.dispose();
  });
});
