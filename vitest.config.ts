import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 20_000,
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
    ]
  }
});
