/** The message from an unknown thrown value, ready to show in the UI. */
export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
