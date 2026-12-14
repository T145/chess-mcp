import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../web/src/lib/api.js';

/** The parts of `RequestInit` this client actually sets, recorded verbatim. */
interface RecordedInit {
  readonly method?: string;
  readonly cache?: string;
  readonly headers?: Headers;
  readonly body?: string;
}

interface Call {
  readonly url: string;
  readonly init: RecordedInit | undefined;
}

/** Replace the network with a fixture that records how the client called it. */
function stubFetch(respond: (call: Readonly<Call>) => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RecordedInit) => {
      const call: Call = { url, init };
      calls.push(call);
      return respond(call);
    })
  );
  return calls;
}

/** The nth call, failing loudly instead of silently reading `undefined`. */
function callAt(calls: readonly Call[], index: number): Call {
  const call = calls.at(index);
  if (call === undefined) throw new Error(`expected at least ${index + 1} recorded call(s)`);
  return call;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function bodyOf(call: Readonly<Call>): Record<string, unknown> {
  const raw = call.init?.body;
  if (typeof raw !== 'string') throw new TypeError('the request body was not a string');
  return JSON.parse(raw) as Record<string, unknown>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API client requests', { tags: ['unit'] }, () => {
  it('reads the session without caching it', async () => {
    stubFetch(() => json({ profile: null }));

    await expect(api.getSession()).resolves.toEqual({ profile: null });
  });

  it('reads the session path and cache mode from the call it made', async () => {
    const calls = stubFetch(() => json({ profile: null }));
    await api.getSession();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/api/auth/session');
    expect(calls[0]?.init?.cache).toBe('no-store');
  });

  it('sends JSON bodies with their content type, and plain calls without one', async () => {
    const calls = stubFetch(() => json({ ok: true }));

    await api.signup({ username: 'alice', name: 'Alice', password: 'hunter22' });
    expect(callAt(calls, 0).init?.method).toBe('POST');
    expect(new Headers(callAt(calls, 0).init?.headers).get('Content-Type')).toBe(
      'application/json'
    );
    expect(bodyOf(callAt(calls, 0))).toEqual({
      username: 'alice',
      name: 'Alice',
      password: 'hunter22'
    });

    await api.getEngine();
    expect(callAt(calls, 1).init?.method).toBeUndefined();
    expect(new Headers(callAt(calls, 1).init?.headers).has('Content-Type')).toBe(false);
  });

  it('omits a seat token that is absent instead of sending it empty', async () => {
    const calls = stubFetch(() => json({ game: {} }));
    const move = { from: 'e2', to: 'e4' };

    await api.move('game-1', move);
    expect(bodyOf(callAt(calls, 0))).toEqual({ move: { from: 'e2', to: 'e4' } });

    await api.move('game-1', move, '');
    expect(bodyOf(callAt(calls, 1))).toEqual({ move: { from: 'e2', to: 'e4' } });

    await api.move('game-1', move, 'token');
    expect(bodyOf(callAt(calls, 2))).toMatchObject({ token: 'token' });
  });

  it('encodes ids in the path so a stray segment cannot reroute the request', async () => {
    const calls = stubFetch(() => json({ game: {} }));
    await api.getGame('a b/c');
    expect(calls[0]?.url).toBe('/api/games/a%20b%2Fc');
  });

  it('surfaces the server error message instead of the status code', async () => {
    stubFetch(() => json({ error: 'That seat is taken' }, 409));

    await expect(api.joinGame('game-1', { name: 'Alice', seat: 'white' })).rejects.toThrow(
      'That seat is taken'
    );
  });

  it('falls back to the status when the failure body carries no message', async () => {
    stubFetch(() => new Response('upstream timed out', { status: 500 }));

    await expect(api.listGames()).rejects.toThrow('Request failed (500)');
  });

  it('treats an empty body as no value and a non-JSON body as text', async () => {
    const calls = stubFetch((call) =>
      call.url === '/api/engine' ? new Response(null, { status: 200 }) : new Response('pong')
    );

    await expect(api.getEngine()).resolves.toBeNull();
    await expect(api.listGames()).resolves.toBe('pong');
    expect(calls).toHaveLength(2);
  });
});
