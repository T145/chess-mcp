import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    /**
     * The level of a suite is decided by what is real inside it, not by its
     * size: `unit` replaces every boundary with a double, `component` renders
     * React into a simulated DOM with faked transports, and `integration`
     * crosses a real socket, database file, temp directory or child process.
     * Filter with `--tags-filter` (`pnpm test:unit` runs the first).
     */
    tags: [
      { name: 'unit', description: 'No real boundary: pure functions and test doubles only' },
      {
        name: 'component',
        description: 'React rendered in a simulated DOM; every transport is faked'
      },
      {
        name: 'integration',
        description: 'Crosses a real socket, database, filesystem or child process'
      }
    ],
    /**
     * Two environments, not two levels: the server suites need Node, and the
     * React suites need a DOM. Both run in the same `pnpm test`, and coverage
     * merges across them.
     */
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['test/**/*.test.ts'],
          testTimeout: 20_000,
          hookTimeout: 20_000
        }
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          /**
           * The default `forks` pool boots a fresh Happy DOM environment for
           * every file, and that boot dominates this project's run. `vmThreads`
           * boots one environment per worker and still gives each file a fresh
           * VM context, so state cannot leak the way `isolate: false` allows.
           */
          pool: 'vmThreads',
          environment: 'happy-dom',
          include: ['web/test/**/*.test.ts', 'web/test/**/*.test.tsx'],
          setupFiles: ['web/test/setup.ts']
        }
      }
    ]
  }
});
