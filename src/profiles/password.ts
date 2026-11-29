import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export interface PasswordHash {
  readonly salt: string;
  readonly hash: string;
  readonly n: number;
  readonly r: number;
  readonly p: number;
}

// scrypt parameters chosen to be safe without making local sign-in sluggish.
const N = 16_384;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAX_MEMORY = 64 * 1024 * 1024;

/** Hash a password with a fresh random salt. Only this record is stored. */
export function hashPassword(password: string): PasswordHash {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEY_LENGTH, { N, r: R, p: P, maxmem: MAX_MEMORY });
  return {
    salt: salt.toString('hex'),
    hash: hash.toString('hex'),
    n: N,
    r: R,
    p: P
  };
}

/** Constant-time password verification against a saved record. */
export function verifyPassword(password: string, stored: Readonly<PasswordHash>): boolean {
  try {
    const expected = Buffer.from(stored.hash, 'hex');
    if (expected.length === 0) return false;
    const actual = scryptSync(password, Buffer.from(stored.salt, 'hex'), expected.length, {
      N: stored.n,
      r: stored.r,
      p: stored.p,
      maxmem: MAX_MEMORY
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
