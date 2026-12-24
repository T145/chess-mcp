import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as LiveApi from '../src/lib/live';

type LiveModule = typeof LiveApi;

const PROBE_MS = 250;
const HIDDEN_PROBE_MS = 2_000;
const PING_MS = 2_000;
const PONG_TIMEOUT_MS = 2_000;

type Listener = (event: { readonly data?: string }) => void;

/** A WebSocket the test drives by hand: open, drop, or answer a frame. */
class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeSocket[] = [];

  readonly url: string;
  readyState = FakeSocket.CONNECTING;
  readonly sent: string[] = [];
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    this.emit('close', {});
  }

  /** The handshake completed. */
  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.emit('open', {});
  }

  /** The server dropped the connection. */
  drop(): void {
    this.readyState = FakeSocket.CLOSED;
    this.emit('close', {});
  }

  /** A frame from the server. */
  receive(message: unknown): void {
    this.emit('message', { data: JSON.stringify(message) });
  }

  private emit(type: string, event: { readonly data?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

function latest(): FakeSocket {
  const socket = FakeSocket.instances.at(-1);
  if (socket === undefined) throw new Error('no socket was opened');
  return socket;
}

let liveModule: LiveModule;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  FakeSocket.instances = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  // startLive also primes the lobby over REST; these tests are about the socket.
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  liveModule = await import('../src/lib/live');
});

afterEach(() => {
  liveModule.stopLive();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the live connection', { tags: ['unit'] }, () => {
  it('opens one socket to /ws and reports connected when it opens', () => {
    liveModule.startLive();

    expect(FakeSocket.instances).toHaveLength(1);
    expect(latest().url).toMatch(/^ws:\/\/.+\/ws$/u);
    expect(liveModule.live.getSnapshot().connected).toBe(false);

    latest().open();
    expect(liveModule.live.getSnapshot().connected).toBe(true);

    // Socket frames still feed the shared state.
    latest().receive({ type: 'snapshot', games: [{ id: 'abc' }] });
    expect(liveModule.live.getSnapshot().games['abc']).toBeDefined();
    expect(liveModule.live.getSnapshot().loaded).toBe(true);
  });

  it('probes every quarter second while the server stays down', () => {
    liveModule.startLive();

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      latest().drop();
      expect(liveModule.live.getSnapshot().connected).toBe(false);

      vi.advanceTimersByTime(PROBE_MS - 1);
      expect(FakeSocket.instances).toHaveLength(attempt);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.instances).toHaveLength(attempt + 1);
    }
  });

  it('reconnects on the spot when the browser regains its network', () => {
    liveModule.startLive();
    latest().drop();
    vi.advanceTimersByTime(100);
    expect(FakeSocket.instances).toHaveLength(1);

    window.dispatchEvent(new Event('online'));
    expect(FakeSocket.instances).toHaveLength(2);

    // The old probe must not stack a second socket on top of the new one.
    latest().open();
    vi.advanceTimersByTime(PROBE_MS * 4);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(liveModule.live.getSnapshot().connected).toBe(true);
  });

  it('probes slowly in a hidden tab and reconnects at once when shown', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    liveModule.startLive();
    latest().drop();

    vi.advanceTimersByTime(HIDDEN_PROBE_MS - 1);
    expect(FakeSocket.instances).toHaveLength(1);

    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(FakeSocket.instances).toHaveLength(2);
    latest().open();
    latest().receive({ type: 'pong' });

    // The probe scheduled while hidden was cleared by the visible-tab wake-up.
    vi.advanceTimersByTime(HIDDEN_PROBE_MS);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(liveModule.live.getSnapshot().connected).toBe(true);
  });

  it('stays connected while pongs answer the heartbeat', () => {
    liveModule.startLive();
    const socket = latest();
    socket.open();
    expect(socket.sent).toEqual(['{"type":"ping"}']);
    socket.receive({ type: 'pong' });

    vi.advanceTimersByTime(PING_MS - 1);
    expect(socket.sent).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(socket.sent).toHaveLength(2);

    for (let round = 0; round < 4; round += 1) {
      socket.receive({ type: 'pong' });
      vi.advanceTimersByTime(PING_MS);
    }
    expect(liveModule.live.getSnapshot().connected).toBe(true);
    expect(socket.sent.length).toBeGreaterThanOrEqual(6);
  });

  it('marks the connection offline when a ping goes unanswered', () => {
    liveModule.startLive();
    const socket = latest();
    socket.open();

    vi.advanceTimersByTime(PONG_TIMEOUT_MS - 1);
    expect(liveModule.live.getSnapshot().connected).toBe(true);

    vi.advanceTimersByTime(1);
    expect(liveModule.live.getSnapshot().connected).toBe(false);

    // The dead socket is replaced by the next fast probe.
    vi.advanceTimersByTime(PROBE_MS - 1);
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it('ignores events from a socket that was already replaced', () => {
    liveModule.startLive();
    const first = latest();
    first.open();
    vi.advanceTimersByTime(PONG_TIMEOUT_MS);
    expect(liveModule.live.getSnapshot().connected).toBe(false);

    vi.advanceTimersByTime(PROBE_MS);
    const second = latest();
    expect(second).not.toBe(first);
    second.open();
    expect(liveModule.live.getSnapshot().connected).toBe(true);

    // The abandoned socket closing or talking later must change nothing.
    first.drop();
    expect(liveModule.live.getSnapshot().connected).toBe(true);
    first.receive({ type: 'snapshot', games: [] });
    expect(liveModule.live.getSnapshot().loaded).toBe(false);
  });

  it('stops probing and listening once stopped', () => {
    liveModule.startLive();
    latest().drop();
    liveModule.stopLive();

    vi.advanceTimersByTime(PROBE_MS * 4);
    window.dispatchEvent(new Event('online'));
    expect(FakeSocket.instances).toHaveLength(1);
  });
});
