import { describe, expect, it } from 'vitest';

import { browserCommand, openInBrowser } from '../src/openBrowser.js';

describe('browser launcher', { tags: ['unit'] }, () => {
  it('uses start with an empty window title on Windows', () => {
    expect(browserCommand('http://127.0.0.1:6464/', 'win32')).toEqual({
      command: 'cmd',
      args: ['/c', 'start', '', 'http://127.0.0.1:6464/']
    });
  });

  it('uses open on macOS', () => {
    expect(browserCommand('http://127.0.0.1:6464/', 'darwin')).toEqual({
      command: 'open',
      args: ['http://127.0.0.1:6464/']
    });
  });

  it('falls back to xdg-open elsewhere', () => {
    expect(browserCommand('http://127.0.0.1:6464/', 'linux')).toEqual({
      command: 'xdg-open',
      args: ['http://127.0.0.1:6464/']
    });
  });

  it('hands the mapped command to the launcher', () => {
    const calls: { command: string; args: readonly string[] }[] = [];
    openInBrowser('http://127.0.0.1:4123/', undefined, (command, args) => {
      calls.push({ command, args });
    });

    const expected = browserCommand('http://127.0.0.1:4123/');
    expect(calls).toEqual([{ command: expected.command, args: expected.args }]);
  });
});
