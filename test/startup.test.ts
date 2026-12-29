import { describe, expect, it } from 'vitest';

import { runStartupTasks, type StartupTask } from '../src/startup.js';

describe('startup tasks', { tags: ['unit'] }, () => {
  it('starts every task before waiting for any to finish', async () => {
    const started: string[] = [];
    const finished: string[] = [];
    const releases: (() => void)[] = [];
    const gate = new Promise<void>((resolve) => {
      releases.push(resolve);
    });
    const tasks: readonly StartupTask[] = [
      {
        name: 'first',
        run: async () => {
          started.push('first');
          await gate;
          finished.push('first');
        }
      },
      {
        name: 'second',
        run: async () => {
          started.push('second');
          await gate;
          finished.push('second');
        }
      }
    ];

    const running = runStartupTasks(tasks, () => {});
    // Both tasks reached their await before either was allowed to finish, so
    // the runner started them together rather than one after the other.
    expect(started).toEqual(['first', 'second']);
    expect(finished).toEqual([]);

    for (const release of releases) release();
    await running;
    expect(finished).toEqual(['first', 'second']);
  });

  it('logs a failing task by name and lets the others finish', async () => {
    const finished: string[] = [];
    const logs: string[] = [];
    await runStartupTasks(
      [
        { name: 'broken', run: () => Promise.reject(new Error('offline')) },
        {
          name: 'healthy',
          run: () => {
            finished.push('healthy');
            return Promise.resolve();
          }
        }
      ],
      (message) => {
        logs.push(message);
      }
    );

    expect(finished).toEqual(['healthy']);
    expect(logs).toEqual(['Startup task broken failed: offline']);
  });
});
