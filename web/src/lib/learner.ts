const LEARNER_KEY = 'chess-mcp:learner-id';
const LEARNER_ID = /^[\w-]{1,64}$/u;

let cached: string | null = null;

function generate(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid.replaceAll('-', '');
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

/**
 * A stable per-browser learner id, used to key course progress. It is local to
 * this machine, matching the app's account-free model.
 */
export function getLearnerId(): string {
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
