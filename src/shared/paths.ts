import { homedir as osHomedir } from 'node:os';
import path from 'node:path';

export interface DataDirOptions {
  readonly platform?: NodeJS.Platform;
  readonly homedir?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/**
 * Pick the OS-appropriate place for saved games:
 * - Windows: %USERPROFILE%\Saved Games\chess-mcp
 * - macOS:   ~/Library/Application Support/chess-mcp
 * - Linux:   $XDG_DATA_HOME/chess-mcp (default ~/.local/share/chess-mcp)
 *
 * Set CHESS_MCP_DATA_DIR to override the location on any platform.
 *
 * This lives beside the other shared helpers so command-line tools can resolve
 * the same directory as the server without loading the SQLite layer.
 */
export function resolveDataDir(options: DataDirOptions = {}): string {
  const platform = options.platform ?? process.platform;
  const home = options.homedir ?? osHomedir();
  const env = options.env ?? process.env;

  const override = env.CHESS_MCP_DATA_DIR?.trim();
  if (override) return path.resolve(override);

  if (platform === 'win32') {
    return path.join(home, 'Saved Games', 'chess-mcp');
  }

  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'chess-mcp');
  }

  const xdgDataHome = env.XDG_DATA_HOME?.trim();
  const base = xdgDataHome ? path.resolve(xdgDataHome) : path.join(home, '.local', 'share');
  return path.join(base, 'chess-mcp');
}
