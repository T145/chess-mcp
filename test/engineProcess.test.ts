import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { BotEngine } from '../src/bots/uci.js';
import { UciEngine } from '../src/engine/uci.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function until(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for the engine.');
    // oxlint-disable-next-line no-await-in-loop -- polling is the point of this helper
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
}

/**
 * The branch the stand-in engine runs once the handshake is answered.
 *
 * `closed-stdin` is an engine that dropped its end of the pipe and lived on: the
 * state Ctrl+C puts Stockfish in, since the signal reaches every process in the
 * foreground group, so the engine is often gone before the server says `quit`.
 */
type Handshake = 'live' | 'closed-stdin' | 'exits';

interface FakeEngine {
  readonly command: string;
  /** The `quit` the engine was asked to process, or null if it never got one. */
  quitRecorded(): string | null;
}

const HANDSHAKE_BRANCHES: Readonly<Record<Handshake, string>> = {
  live: "    process.stdout.write('readyok\\n');",
  'closed-stdin': [
    '    process.stdin.pause();',
    '    try { closeSync(0); } catch { /* the descriptor is already gone */ }',
    "    process.stdout.write('readyok\\n');"
  ].join('\n'),
  // Flush before exiting, so the handshake still reaches the server.
  exits: "    process.stdout.write('readyok\\n', () => { process.exit(0); });"
};

/**
 * A stand-in UCI engine on disk: it answers the handshake both clients send and
 * records the `quit` it is asked for, so a test can tell a graceful stop from the
 * kill that follows one.
 *
 * The script runs through its `#!` line, which needs a POSIX shell to find the
 * interpreter, hence the platform guard on the suites below.
 */
function fakeEngine(handshake: Handshake): FakeEngine {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-uci-'));
  dirs.push(dir);
  const marker = path.join(dir, 'quit.txt');
  const command = path.join(dir, 'fake-engine.mjs');

  const script = [
    `#!${process.execPath}`,
    "import { closeSync, writeFileSync } from 'node:fs';",
    "import { createInterface } from 'node:readline';",
    `const QUIT_MARKER = ${JSON.stringify(marker)};`,
    '',
    "createInterface({ input: process.stdin }).on('line', (line) => {",
    "  if (line === 'uci') {",
    "    process.stdout.write('id name Fakefish\\nuciok\\n');",
    '    return;',
    '  }',
    "  if (line === 'isready') {",
    HANDSHAKE_BRANCHES[handshake],
    '    return;',
    '  }',
    "  if (line !== 'quit') return;",
    '  writeFileSync(QUIT_MARKER, line);',
    '  process.exit(0);',
    '});',
    ''
  ].join('\n');

  writeFileSync(command, script);
  chmodSync(command, 0o755);
  return {
    command,
    quitRecorded: () => (existsSync(marker) ? readFileSync(marker, 'utf8') : null)
  };
}

describe.skipIf(process.platform === 'win32')('review engine lifecycle', () => {
  it('says quit so Stockfish stops itself', async () => {
    const fixture = fakeEngine('live');
    const engine = await UciEngine.start(fixture.command, { timeoutMs: 15_000 });

    expect(engine.engineName).toBe('Fakefish');
    expect(engine.alive).toBe(true);

    await engine.dispose();

    expect(engine.alive).toBe(false);
    expect(fixture.quitRecorded()).toBe('quit');
  });

  it('reports a broken pipe as the engine stopping, not as a crash', async () => {
    const fixture = fakeEngine('closed-stdin');
    const engine = await UciEngine.start(fixture.command, { timeoutMs: 15_000 });

    // The engine no longer reads its stdin, so the search it is handed fails with
    // EPIPE. That failure is the engine's death: the caller gets a cause, and the
    // session stops instead of taking the server down.
    await expect(engine.analyze(START_FEN, { depth: 4, movetimeMs: 2_000 })).rejects.toThrow(
      /stopped accepting commands/ui
    );
    expect(engine.alive).toBe(false);

    await engine.dispose();
    expect(fixture.quitRecorded()).toBeNull();
  });

  it('leaves an engine that already exited alone instead of writing to it', async () => {
    const fixture = fakeEngine('exits');
    const engine = await UciEngine.start(fixture.command, { timeoutMs: 15_000 });

    await until(() => !engine.alive);
    await engine.dispose();

    expect(fixture.quitRecorded()).toBeNull();
  });
});

describe.skipIf(process.platform === 'win32')('bot engine lifecycle', () => {
  it('says quit so a seated bot releases its engine', async () => {
    const fixture = fakeEngine('live');
    const engine = await BotEngine.start({ command: fixture.command });

    expect(engine.engineName).toBe('Fakefish');

    await engine.dispose();

    expect(fixture.quitRecorded()).toBe('quit');
  });

  it('fails the seat when the engine stops accepting commands', async () => {
    const fixture = fakeEngine('closed-stdin');
    const engine = await BotEngine.start({ command: fixture.command });

    // An engine that cannot be commanded any more takes no move, and the request
    // after it reports why instead of waiting out the move timeout.
    expect(await engine.move(START_FEN, ['depth', '4'], 2_000)).toBe('');
    expect(() => engine.move(START_FEN, ['depth', '4'], 2_000)).toThrow(
      /stopped accepting commands/ui
    );

    await engine.dispose();
    expect(fixture.quitRecorded()).toBeNull();
  });
});
