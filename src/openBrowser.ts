import { spawn } from 'node:child_process';

export interface BrowserCommand {
  readonly command: string;
  readonly args: readonly string[];
}

/**
 * The command each platform uses to hand a URL to the default browser.
 * `start` treats its first argument as the window title, hence the empty one.
 */
export function browserCommand(
  url: string,
  platform: NodeJS.Platform = process.platform
): BrowserCommand {
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '', url] };
  if (platform === 'darwin') return { command: 'open', args: [url] };
  return { command: 'xdg-open', args: [url] };
}

/** Signature of the process launcher, injectable so tests never open a window. */
export type BrowserLauncher = (command: string, args: readonly string[]) => void;

/**
 * Open a URL in the default browser as a detached process. Failures (no
 * desktop, no `xdg-open`, blocked launcher) are reported and never thrown, so
 * a headless host still gets a working MCP server.
 */
export function openInBrowser(
  url: string,
  onError?: (message: string) => void,
  launcher?: BrowserLauncher
): void {
  const { command, args } = browserCommand(url);
  if (launcher) {
    launcher(command, args);
    return;
  }

  try {
    const child = spawn(command, [...args], { detached: true, stdio: 'ignore' });
    child.on('error', (error) => {
      onError?.(`Could not open a browser: ${error.message}`);
    });
    child.unref();
  } catch (error) {
    onError?.(
      `Could not open a browser: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
