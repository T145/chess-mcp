/**
 * An expected, user-facing error (invalid move, missing token, unknown game).
 * The REST layer maps these to 400 responses and the MCP SDK turns thrown
 * errors into `isError: true` tool results.
 */
export class UserError extends Error {
  readonly status: number = 400;

  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}
