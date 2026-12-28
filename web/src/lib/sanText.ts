import { Chess } from 'chess.js';

import type { PieceColor, PieceKind } from './pieceThemes';

/** Where an informational lesson's move numbers are placed: the course's line. */
export interface SanAnchor {
  /** Position the anchor moves start from. */
  readonly startFen: string;
  /** Opening moves in SAN; mentions replay against this prefix. */
  readonly moves: readonly string[];
}

export interface SanMove {
  readonly moveNumber: number;
  readonly side: PieceColor;
  /** The SAN as written, without the move number: "Nf6", "exd5", "Bb5+" or "0-0". */
  readonly san: string;
  /** Piece to draw in place of the leading letter, or null for a pawn / castling. */
  readonly piece: PieceKind | null;
  /** What follows the piece icon: "f6", "xd5", "b5+", "O-O". */
  readonly rest: string;
  /** 1-based ply the move belongs to, or null when it could not be placed. */
  readonly ply: number | null;
  /** Position after the move, or null when the mention does not fit the board. */
  readonly fen: string | null;
  readonly from: string | null;
  readonly to: string | null;
}

export type SanTextSegment =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'move'; readonly move: SanMove };

/** Move number right before a SAN token: "12." is White, "12..." (or "12..") is Black. */
const MOVE_NUMBER = /(?<![\p{N}])(\d{1,3})(\.{1,3})\s*$/u;

const PIECE_LETTERS: Readonly<Record<string, PieceKind | undefined>> = {
  K: 'k',
  Q: 'q',
  R: 'r',
  B: 'b',
  N: 'n'
};

/**
 * SAN as prose writes it: castling, a piece move with optional disambiguation
 * and capture, or a pawn move/capture (with optional promotion), then check or
 * mate and annotation marks. Bounded so words are never split.
 */
const SAN_TOKEN =
  /(?<![\p{L}\p{N}])(?:O-O(?:-O)?|0-0(?:-0)?|[KQRBN](?:[a-h][1-8]|[a-h]|[1-8])?x?[a-h][1-8]|(?:[a-h]x)?[a-h][1-8])(?:=[QRBN])?(?:[+#])?(?:[!?]{1,2})?(?![\p{L}\p{N}])/gu;

interface PlayedMove {
  readonly san: string;
  readonly fen: string;
  readonly from: string;
  readonly to: string;
  readonly side: PieceColor;
}

/** Play `san` after `prefix` from the anchor position, or null when it is not legal. */
function playAt(startFen: string, prefix: readonly string[], san: string): PlayedMove | null {
  try {
    const chess = new Chess(startFen);
    for (const move of prefix) chess.move(move);
    const played = chess.move(san.replaceAll('0', 'O').replace(/[!?]+$/u, ''));
    return {
      san: played.san,
      fen: chess.fen(),
      from: played.from,
      to: played.to,
      side: played.color === 'w' ? 'white' : 'black'
    };
  } catch {
    return null;
  }
}

/** Split SAN into the piece letter (as a kind) and the squares that follow it. */
export function splitSan(san: string): { readonly piece: PieceKind | null; readonly rest: string } {
  const kind = PIECE_LETTERS[san.charAt(0)];
  return kind ? { piece: kind, rest: san.slice(1) } : { piece: null, rest: san };
}

/** The CSS class of the bundled Chess V3 glyph for a piece and side. */
const PIECE_CLASSES: Readonly<Record<PieceKind, string>> = {
  k: 'king',
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
  p: 'pawn'
};

export function pieceGlyphClass(piece: PieceKind, side: PieceColor): string {
  return `move-piece ${PIECE_CLASSES[piece]}-${side}`;
}

function sameLine(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((move, index) => move === b[index]);
}

/**
 * Parse a lesson's prose into text and move segments, each move carrying the
 * position it reaches so the course board can show it.
 *
 * A mention resolves like a reader following the text: `main` is the story's
 * line (seeded with the course's opening moves) and grows as the text plays on;
 * a move that repeats an earlier ply is a reference replayed from the main
 * line's prefix, and the following moves of that paragraph continue the branch
 * it opened. Every newline returns to the main line, so a sideline discussed
 * mid-lesson never captures the paragraph after it. A bare SAN token only
 * counts as a move when it directly follows one ("2. exd5 Nf6"); anywhere else
 * a square like "the c5 bishop" stays prose. Mentions that cannot be replayed
 * keep their rendering but carry no position.
 */
export function parseSanText(text: string, anchor: Readonly<SanAnchor>): SanTextSegment[] {
  const segments: SanTextSegment[] = [];
  const main: string[] = [...anchor.moves];
  let branch: string[] = [...main];
  let atMain = true;
  let cursor = 0;
  let lastSegmentWasMove = false;

  const pushText = (value: string): void => {
    if (value.length === 0) return;
    segments.push({ kind: 'text', text: value });
    if (value.trim().length > 0) lastSegmentWasMove = false;
  };

  for (const match of text.matchAll(SAN_TOKEN)) {
    const index = match.index ?? 0;
    const san = match[0];
    const before = text.slice(cursor, index);
    const numbered = MOVE_NUMBER.exec(before);
    const afterLineBreak = before.includes('\n');

    if (!numbered) {
      const bare = lastSegmentWasMove && before.trim().length === 0 && !afterLineBreak;
      if (!bare) continue;
    }

    if (afterLineBreak) {
      branch = [...main];
      atMain = true;
    }

    let ply: number;
    let moveNumber: number;
    const digits = numbered?.[1];
    if (numbered && digits !== undefined) {
      moveNumber = Number(digits);
      ply = (numbered[2] ?? '.').length >= 2 ? moveNumber * 2 : moveNumber * 2 - 1;
    } else {
      ply = branch.length + 1;
      moveNumber = Math.ceil(ply / 2);
    }

    // The cursor carries the current branch; the main line covers a ply the
    // branch is too short to know about.
    const base = ply - 1 <= branch.length ? branch : ply - 1 <= main.length ? main : null;
    const prefix = base ? base.slice(0, ply - 1) : null;
    const played = prefix ? playAt(anchor.startFen, prefix, san) : null;

    if (played && prefix) {
      if (atMain && ply === main.length + 1) {
        main.push(played.san);
        branch = [...main];
        atMain = true;
      } else {
        branch = [...prefix, played.san];
        atMain = branch.length <= main.length && sameLine(branch, main.slice(0, branch.length));
      }
    }

    const { piece, rest } = splitSan(san);
    pushText(before);
    segments.push({
      kind: 'move',
      move: {
        moveNumber,
        side: played?.side ?? (ply % 2 === 1 ? 'white' : 'black'),
        san,
        piece,
        rest,
        ply: played ? ply : null,
        fen: played?.fen ?? null,
        from: played?.from ?? null,
        to: played?.to ?? null
      }
    });
    lastSegmentWasMove = true;
    cursor = index + san.length;
  }

  pushText(text.slice(cursor));
  return segments;
}
