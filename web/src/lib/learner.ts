import { getAccount } from './account';

const LEARNER_KEY = 'chess-mcp:learner-id';
const LEARNER_ID = /^[\w-]{1,64}$/u;

let cached: string | null = null;

function generate(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid.replaceAll('-', '');
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

/**
 * A stable course-progress learner id. A signed-in account uses its profile id,
 * so progress follows the learner to any browser; a signed-out browser keeps a
 * stable local id of its own.
 */
export function getLearnerId(): string {
  const account = getAccount();
  return account ? account.id : browserLearnerId();
}

/** The anonymous, per-browser id used while no account is signed in. */
function browserLearnerId(): string {
  if (cached) return cached;
  try {
    const existing = window.localStorage.getItem(LEARNER_KEY);
    if (existing && LEARNER_ID.test(existing)) {
      cached = existing;
      return cached;
    }
  } catch {
    // Private-mode storage can throw; fall through to a session-only id.
  }

  const id = generate().slice(0, 64);
  cached = LEARNER_ID.test(id) ? id : 'learner';
  try {
    window.localStorage.setItem(LEARNER_KEY, cached);
  } catch {
    // The in-memory id still works for this tab.
  }
  return cached;
}
