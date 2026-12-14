import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { EngineManager } from '../src/engine/manager.js';
import type { EngineInstaller } from '../src/engine/install.js';
import type { EngineSession } from '../src/engine/uci.js';

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'chess-mcp-manager-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface FakeSession extends EngineSession {
  alive: boolean;
}

/** Sessions that can be marked dead, for the recovery tests. */
function fakeCreateSession(): {
  sessions: FakeSession[];
  createSession: () => Promise<EngineSession>;
} {
  const sessions: FakeSession[] = [];
  const createSession = (): Promise<EngineSession> => {
    const session: FakeSession = {
      engineName: `Fakefish ${sessions.length + 1}`,
      alive: true,
      analyze: () => Promise.reject(new Error('unused')),
      dispose: () => {
        session.alive = false;
        return Promise.resolve();
      }
    };
    sessions.push(session);
    return Promise.resolve(session);
  };
  return { sessions, createSession };
}

function fakeManager(
  createSession: () => Promise<EngineSession>,
  probe: (command: string) => Promise<{ name: string } | null> = () =>
    Promise.resolve({ name: 'Fakefish' })
): EngineManager {
  return new EngineManager({
    dataDir: null,
    explicitPath: '/fake/stockfish',
    autoInstall: false,
    autoStart: false,
    platform: 'linux',
    arch: 'x64',
    env: { PATH: '' },
    home: '/nonexistent',
    probe,
    createSession
  });
}

describe('EngineManager install hook', { tags: ['integration'] }, () => {
  it('runs the hook when a managed engine install begins', async () => {
    let hooks = 0;
    const session: EngineSession = {
      engineName: 'Stockfish test',
      alive: true,
      analyze: () => Promise.reject(new Error('unused')),
      dispose: () => Promise.resolve()
    };
    const installer = {
      isInstalled: () => Promise.resolve(null),
      install: () => Promise.resolve({ path: '/fake/stockfish', name: 'Stockfish test' }),
      asset: null
    } as unknown as EngineInstaller;

    const manager = new EngineManager({
      dataDir: tempDir(),
      installer,
      platform: 'linux',
      arch: 'x64',
      autoInstall: true,
      autoStart: false,
      probe: () => Promise.resolve(null),
      createSession: () => Promise.resolve(session),
      onInstallStart: () => {
        hooks += 1;
      }
    });

    manager.start();
    await manager.waitForEngine();
    expect(hooks).toBe(1);
    await manager.dispose();
  });
});

describe('EngineManager session recovery', { tags: ['integration'] }, () => {
  it('resolves a replacement engine when the live session has exited', async () => {
    const { sessions, createSession } = fakeCreateSession();
    const manager = fakeManager(createSession);
    try {
      manager.start();
      const first = await manager.waitForEngine();
      expect(sessions).toHaveLength(1);
      expect(first).toBe(sessions[0]);
      expect(manager.status().phase).toBe('available');

      // The process exits: a FEN it refused, an OOM kill, a signal.
      const live = sessions[0];
      if (!live) throw new Error('no session was created');
      live.alive = false;
      // The status stops claiming the engine is healthy.
      expect(manager.status().phase).toBe('failed');
      expect(manager.status().error).toMatch(/exited/ui);

      const second = await manager.waitForEngine();
      expect(sessions).toHaveLength(2);
      expect(second).toBe(sessions[1]);
      expect(manager.status().phase).toBe('available');
    } finally {
      await manager.dispose();
    }
  });

  it('shares one replacement between concurrent callers', async () => {
    const { sessions, createSession } = fakeCreateSession();
    const manager = fakeManager(createSession);
    try {
      manager.start();
      await manager.waitForEngine();
      const live = sessions[0];
      if (!live) throw new Error('no session was created');
      live.alive = false;

      const [a, b] = await Promise.all([manager.waitForEngine(), manager.waitForEngine()]);
      expect(sessions).toHaveLength(2);
      expect(a).toBe(b);
      expect(a).toBe(sessions[1]);
    } finally {
      await manager.dispose();
    }
  });

  it('reports an unavailable engine when no replacement can be found', async () => {
    const { sessions, createSession } = fakeCreateSession();
    let probes = 0;
    const manager = fakeManager(createSession, () =>
      Promise.resolve(probes++ === 0 ? { name: 'Fakefish' } : null)
    );
    try {
      manager.start();
      await manager.waitForEngine();
      const live = sessions[0];
      if (!live) throw new Error('no session was created');
      live.alive = false;

      // Terminates instead of retrying forever, and does not invent a session.
      await expect(manager.waitForEngine()).rejects.toThrow(/not found|not available/ui);
      expect(sessions).toHaveLength(1);
    } finally {
      await manager.dispose();
    }
  });

  it('does not spawn an engine after the manager is disposed', async () => {
    const { sessions, createSession } = fakeCreateSession();
    const manager = fakeManager(createSession);
    manager.start();
    await manager.waitForEngine();
    await manager.dispose();

    await expect(manager.waitForEngine()).rejects.toThrow(/not available|shut down/ui);
    expect(sessions).toHaveLength(1);
  });
});

