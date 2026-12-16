import type { ChessPlatform } from './protocol.js';

/** Every external chess service a profile can link. */
export const CHESS_PLATFORMS = ['chesscom', 'lichess'] as const satisfies readonly ChessPlatform[];

/** Display names shared by the server, MCP tools, and the web app. */
export const PLATFORM_LABELS: Readonly<Record<ChessPlatform, string>> = {
  chesscom: 'Chess.com',
  lichess: 'Lichess'
};

export function isChessPlatform(value: unknown): value is ChessPlatform {
  return value === 'chesscom' || value === 'lichess';
}
