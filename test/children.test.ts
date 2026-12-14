import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';

import { afterEach, describe, expect, it } from 'vitest';

import { killTrackedChildren, trackChild, trackedChildCount } from '../src/shared/children.js';

const spawned: ChildProcess[] = [];

/** A portable child that stays alive until something kills it. */
function slowChild(): ChildProcess {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
    stdio: 'ignore'
  });
  spawned.push(child);
  return child;
}

afterEach(() => {
  for (const child of spawned.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
});

describe('child process reaper', { tags: ['integration'] }, () => {
  it('kills a tracked child so no engine outlives the server', async () => {
    const child = slowChild();
    trackChild(child);

    expect(killTrackedChildren()).toBeGreaterThanOrEqual(1);
    await once(child, 'exit');
    expect(child.signalCode).toBe('SIGKILL');
  });

  it('leaves a child that was disposed normally alone', async () => {
    const child = slowChild();
    const untrack = trackChild(child);
    const before = trackedChildCount();
    untrack();
    expect(trackedChildCount()).toBe(before - 1);

    killTrackedChildren();
    // Nothing is watching it any more, so the sweep does not touch it.
    expect(child.exitCode).toBeNull();
    expect(child.signalCode).toBeNull();

    child.kill('SIGKILL');
    await once(child, 'exit');
  });

  it('installs the exit hook once, not once per child', () => {
    trackChild(slowChild());
    const afterFirst = process.listenerCount('exit');
    trackChild(slowChild());
    expect(process.listenerCount('exit')).toBe(afterFirst);
  });
});
