/**
 * Background startup work.
 *
 * Each cache a service fills on boot is a task: piece themes, board assets,
 * openings, puzzles, bot engines. Starting them together lets the network and
 * disk stay busy while the server binds and answers requests, and one task
 * failing is logged without stopping the others.
 */

/** One piece of background startup work. */
export interface StartupTask {
  /** Names the task in its failure log line. */
  readonly name: string;
  /** Do the work; may reject. */
  run(): Promise<void>;
}

/**
 * Start every task at once and settle once all have finished. A rejecting task
 * is logged by name and leaves the rest running, so the returned promise never
 * rejects.
 */
export async function runStartupTasks(
  tasks: readonly Readonly<StartupTask>[],
  log: (message: string) => void
): Promise<void> {
  await Promise.all(
    tasks.map(async (task) => {
      try {
        await task.run();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(`Startup task ${task.name} failed: ${message}`);
      }
    })
  );
}
