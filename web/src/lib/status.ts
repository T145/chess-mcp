import type { Color, PublicGame, PublicSeat } from '../../../src/shared/protocol';
import { capitalize } from '../../../src/shared/text';

export { capitalize };

export function describeStatus(game: Readonly<PublicGame>): string {
  const { status } = game;
  if (status.phase === 'playing') {
    return `${capitalize(game.turn)} to move${game.inCheck ? ' — check!' : ''}`;
  }
  if (status.phase === 'checkmate') {
    return `Checkmate — ${capitalize(status.winner ?? '')} wins`;
  }
  if (status.phase === 'resigned') {
    return `Resignation — ${capitalize(status.winner ?? '')} wins`;
  }
  if (status.phase === 'timeout') {
    return `Timeout — ${capitalize(status.winner ?? '')} wins`;
  }
  return `Draw — ${status.reason}`;
}

export function seatLabel(seat: PublicSeat): string {
  if (seat.kind === 'open') return 'Open seat';
  return seat.name;
}

export function seatKindLabel(seat: PublicSeat): string {
  if (seat.kind === 'bot') return 'Bot';
  if (seat.kind === 'llm') return 'LLM';
  if (seat.kind === 'human') return 'Human';
  return 'Open';
}

export function resultLabel(game: PublicGame): string | null {
  if (game.status.phase === 'playing') return null;
  if (
    game.status.phase === 'checkmate' ||
    game.status.phase === 'resigned' ||
    game.status.phase === 'timeout'
  ) {
    return `${capitalize(game.status.winner ?? '')} wins`;
  }
  return 'Draw';
}

export function movePairs(
  moves: PublicGame['moves'],
  initialFen?: string
): Array<{
  number: number;
  white: PublicGame['moves'][number] | null;
  black: PublicGame['moves'][number] | null;
}> {
  type Move = PublicGame['moves'][number] | null;
  const rows: Array<{ number: number; white: Move; black: Move }> = [];
  // A custom start can have Black move first and start at any move number.
  const fields = (initialFen ?? '').trim().split(/\s+/u);
  let blackToMove = fields[1] === 'b';
  const parsed = Math.trunc(Number(fields[5] ?? '1'));
  let number = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  let index = 0;
  while (index < moves.length) {
    const white = blackToMove ? null : (moves[index++] ?? null);
    const black = moves[index] ?? null;
    if (black !== null) index += 1;
    rows.push({ number, white, black });
    number += 1;
    blackToMove = false;
  }
  return rows;
}

export function activeColor(game: PublicGame): Color | null {
  return game.status.phase === 'playing' ? game.turn : null;
}
