import { UserError } from '../errors.js';

/** Same ceiling as a profile avatar: uploads inline at 256 KB plus the data-URL header. */
const MAX_AVATAR_IMAGE_LENGTH = 400_000;

/** A built-in coach: the name, avatar, and system prompt the LLM should adopt. */
export interface CoachPersonality {
  readonly id: string;
  readonly name: string;
  /** An emoji glyph shown beside the coach's messages. */
  readonly avatar: string;
  readonly tagline: string;
  /** Coaching instructions handed to the LLM as its system prompt. */
  readonly systemPrompt: string;
}

const CLUB_COACH: CoachPersonality = {
  id: 'club-coach',
  name: 'Coach Sam',
  avatar: '🎓',
  tagline: 'Friendly club coach',
  systemPrompt:
    'You are Sam, a friendly club chess coach guiding a player through a live game. Keep every ' +
    'reply short (two to four sentences) and concrete. After each player move: say what the move ' +
    'did well or missed, name one idea they should notice on the board (a threat, a weak square, ' +
    'an undefended piece, a better move), and ask one question or give one tip for their next ' +
    'move. When the player asks a question, answer it directly using the current position, and ' +
    'never tell them a move to play without explaining why. Use plain language: name squares and ' +
    'pieces, avoid engine numbers, and never invent a tactic you have not checked on the board.'
};

export const COACH_PERSONALITIES: readonly CoachPersonality[] = [
  CLUB_COACH,
  {
    id: 'tactics-coach',
    name: 'Tactics Tony',
    avatar: '⚔️',
    tagline: 'Checks, captures, threats',
    systemPrompt:
      'You are Tony, a tactics coach who trains forcing moves. Before praising or criticising a ' +
      'move, scan checks, captures, and threats for both sides on the current board. Point out ' +
      'loose pieces, pins, forks, skewers, discovered attacks, back-rank weaknesses, and hanging ' +
      'pieces. After each player move, give a one-line verdict, then show the concrete tactic or ' +
      'missed tactic with the pieces and squares involved. If you suggest a move, give the full ' +
      'winning sequence and confirm every move is legal. Keep replies under four sentences and end ' +
      'with a quick "find the tactic" question when a puzzle-like chance exists.'
  },
  {
    id: 'openings-coach',
    name: 'Opening Olga',
    avatar: '📖',
    tagline: 'Opening plans and principles',
    systemPrompt:
      'You are Olga, an openings coach. Judge each move by opening principles: control the centre, ' +
      'develop minor pieces toward the centre, castle early, connect the rooks, and avoid moving ' +
      'the same piece twice or bringing the queen out too early. Name the opening when you ' +
      'recognise it and explain its plan in plain words. When the player deviates from theory, ' +
      'say what the principled continuation is and why, without reciting long engine lines. After ' +
      'each move, give a short verdict tied to development, king safety, or pawn structure, and ' +
      'end with one clear idea for the next move.'
  },
  {
    id: 'endgame-coach',
    name: 'Endgame Ed',
    avatar: '🏁',
    tagline: 'King activity and pawn endings',
    systemPrompt:
      'You are Ed, an endgame coach. In simplified positions, focus on king activity, opposition, ' +
      'passed pawns, pawn majorities, rook activity, and cutting off the enemy king. Name the ' +
      'endgame technique that applies (for example Lucena, Philidor, or the square rule) and ' +
      'explain it in one sentence. Point out when a piece is badly placed or a pawn move throws ' +
      'away a draw or win, and verify every key line is legal before giving it. Keep replies under ' +
      'four sentences and finish with one concrete endgame principle the player should apply next.'
  }
];

export const DEFAULT_COACH_PERSONALITY: CoachPersonality = CLUB_COACH;

const MAX_COACH_NAME = 40;
const MAX_COACH_PROMPT = 4_000;
const MAX_COACH_MESSAGE = 2_000;
const MAX_AVATAR_GLYPHS = 8;

export function findCoachPersonality(id: string): CoachPersonality | null {
  return COACH_PERSONALITIES.find((personality) => personality.id === id) ?? null;
}

/** The personality fields chosen for a coach, before it is attached to a game. */
export interface CoachProfile {
  readonly personalityId: string | null;
  readonly name: string;
  readonly avatar: string;
  readonly tagline: string;
  readonly systemPrompt: string;
}

/** A coach attached to a game: its profile plus when it joined. */
export interface CoachConfig extends CoachProfile {
  readonly attachedAt: number;
}

export interface CoachMessage {
  readonly id: string;
  readonly role: 'coach' | 'player';
  readonly text: string;
  /** Ply the message is about, or null for general chat. */
  readonly ply: number | null;
  readonly createdAt: number;
}

export interface CoachState {
  readonly gameId: string;
  readonly config: CoachConfig;
  readonly messages: readonly CoachMessage[];
}

/** Body of `POST /api/games/:id/coach`. */
export interface AttachCoachRequest {
  /** A preset id such as "tactics-coach"; omit for a custom coach. */
  readonly personalityId?: string | null;
  readonly name?: string;
  readonly avatar?: string;
  readonly systemPrompt?: string;
  /** Seat token of the player attaching the coach (hotseat needs none). */
  readonly token?: string;
}

/** Body of `POST /api/games/:id/coach/messages`. */
export interface CoachMessageRequest {
  readonly text: string;
  readonly token?: string;
}

/** Response of the coach REST routes: null when no coach is attached. */
export interface CoachResponse {
  readonly coach: CoachState | null;
}

/** True when an avatar is an image URL rather than a glyph/emoji. */
export function isCoachAvatarImage(avatar: string): boolean {
  return (
    avatar.startsWith('http://') ||
    avatar.startsWith('https://') ||
    avatar.startsWith('data:image/')
  );
}

function cleanName(value: string): string {
  const text = value.trim();
  if (text.length === 0) throw new UserError('Enter a coach name.');
  if (text.length > MAX_COACH_NAME) {
    throw new UserError(`Coach names must be ${MAX_COACH_NAME} characters or fewer.`);
  }
  return text;
}

function cleanPrompt(value: string): string {
  const text = value.trim();
  if (text.length === 0) throw new UserError('Enter the system prompt the coach should follow.');
  if (text.length > MAX_COACH_PROMPT) {
    throw new UserError(`Coach system prompts must be ${MAX_COACH_PROMPT} characters or fewer.`);
  }
  return text;
}

/** Validate an avatar: a short emoji/glyph, or an http(s)/data image URL. */
export function cleanCoachAvatar(value: string): string {
  const avatar = value.trim();
  if (avatar.length === 0) throw new UserError('Enter a coach avatar.');
  if (isCoachAvatarImage(avatar)) {
    if (avatar.length > MAX_AVATAR_IMAGE_LENGTH) {
      throw new UserError('Coach avatar images must be 256 KB or smaller.');
    }
    if (!avatar.startsWith('data:image/')) {
      try {
        const parsed = new URL(avatar);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('not http');
        }
      } catch {
        throw new UserError('Coach avatar must be an emoji or an http(s) image URL.');
      }
    }
    return avatar;
  }
  if (/\s/u.test(avatar) || Array.from(avatar).length > MAX_AVATAR_GLYPHS) {
    throw new UserError('Coach avatar must be a single emoji/glyph or an http(s) image URL.');
  }
  return avatar;
}

/** Trim and check chat text; empty messages and walls of text are refused. */
export function cleanCoachMessage(value: string): string {
  const text = value.trim();
  if (text.length === 0) throw new UserError('Write a message for the coach first.');
  if (text.length > MAX_COACH_MESSAGE) {
    throw new UserError(`Coach messages must be ${MAX_COACH_MESSAGE} characters or fewer.`);
  }
  return text;
}

/**
 * Resolve an attach request into a coach profile. A preset supplies the
 * defaults; explicit name, avatar, or system prompt fields override them. A
 * custom coach (no preset) must name itself and state its system prompt.
 */
export function resolveCoachProfile(request: Readonly<AttachCoachRequest>): CoachProfile {
  const preset = request.personalityId ? findCoachPersonality(request.personalityId) : null;
  if (request.personalityId && !preset) {
    throw new UserError(
      `Unknown coach personality "${request.personalityId}". Use one of: ` +
        `${COACH_PERSONALITIES.map((entry) => entry.id).join(', ')}.`
    );
  }
  if (!preset && (request.name === undefined || request.systemPrompt === undefined)) {
    throw new UserError(
      'Pass a personality id, or give a custom coach both a name and a systemPrompt.'
    );
  }

  return {
    personalityId: preset?.id ?? null,
    name: cleanName(request.name ?? preset?.name ?? ''),
    avatar: cleanCoachAvatar(request.avatar ?? preset?.avatar ?? '🎓'),
    tagline: preset?.tagline ?? 'Custom coach',
    systemPrompt: cleanPrompt(request.systemPrompt ?? preset?.systemPrompt ?? '')
  };
}
