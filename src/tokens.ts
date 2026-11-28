import { createHash, randomBytes } from 'node:crypto';

/** SHA-256 hex digest used to store seat and course author tokens. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A fresh high-entropy token, returned to the caller exactly once. */
export function newToken(): string {
  return randomBytes(18).toString('hex');
}
