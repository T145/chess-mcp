import type { IncomingMessage, Server } from 'node:http';

import { WebSocket, WebSocketServer } from 'ws';

import type { WsServerMessage } from '../shared/protocol.js';
import type { CoachRoutes } from '../coach/service.js';
import type { ReviewRoutes } from '../review/service.js';
import type { ProgressRoutes } from '../courses/progress.js';
import type { CourseRoutes } from '../courses/store.js';
import { isRecord } from '../shared/guards.js';
import type { GameStore, StoreEvent } from '../store.js';

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** The browser sends nothing but its liveness ping, so a small frame cap is plenty. */
const MAX_CLIENT_MESSAGE_BYTES = 1_024;

function isPing(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) && parsed.type === 'ping';
  } catch {
    return false;
  }
}

function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    return ALLOWED_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}

function send(socket: Readonly<WebSocket>, message: Readonly<WsServerMessage>): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // The client disappeared between the readyState check and send.
  }
}

function broadcast(clients: Iterable<WebSocket>, message: Readonly<WsServerMessage>): void {
  const payload = JSON.stringify(message);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(payload);
      } catch {
        // Ignore broken sockets; the close handler removes them.
      }
    }
  }
}

interface WebSocketOptions {
  readonly allowViteHmr?: boolean;
  readonly review?: ReviewRoutes | null;
  readonly courses?: CourseRoutes | null;
  readonly courseProgress?: ProgressRoutes | null;
  readonly coach?: CoachRoutes | null;
}

export function attachWebSocket(
  server: Readonly<Server>,
  store: Readonly<GameStore>,
  options: WebSocketOptions = {}
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE_BYTES });

  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      pathname = '/';
    }

    if (pathname !== '/ws') {
      if (!options.allowViteHmr) socket.destroy();
      return;
    }

    if (!originAllowed(req.headers.origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (socket) => {
    socket.on('error', () => {
      // The close event cleans up the connection.
    });
    socket.on('message', (raw) => {
      // Answer the client's liveness probe so a hung event loop cannot keep its
      // connectivity indicator green.
      const text = Buffer.isBuffer(raw)
        ? raw.toString('utf8')
        : Array.isArray(raw)
          ? Buffer.concat(raw).toString('utf8')
          : Buffer.from(raw).toString('utf8');
      if (isPing(text)) send(socket, { type: 'pong' });
    });
    send(socket, { type: 'hello', serverTime: Date.now() });
    send(socket, { type: 'snapshot', games: store.list() });
    if (options.review) send(socket, { type: 'engine', engine: options.review.engineStatus() });
    if (options.courses) send(socket, { type: 'courses', courses: options.courses.list() });
  });

  const unsubscribe = store.subscribe((event: Readonly<StoreEvent>) => {
    const message: WsServerMessage =
      event.type === 'game'
        ? { type: 'game', game: event.game }
        : { type: 'deleted', id: event.id };
    broadcast(wss.clients, message);
  });

  const unsubscribeReview =
    options.review?.subscribe((id, review) => {
      broadcast(wss.clients, { type: 'review', id, review });
    }) ?? (() => {});

  const unsubscribeCourses =
    options.courses?.subscribe((event) => {
      broadcast(
        wss.clients,
        event.type === 'course'
          ? { type: 'course', course: event.course }
          : { type: 'course-deleted', id: event.id }
      );
    }) ?? (() => {});

  const unsubscribeProgress =
    options.courseProgress?.subscribe((event) => {
      broadcast(wss.clients, { type: 'course-progress', progress: event.progress });
    }) ?? (() => {});

  const unsubscribeEngine =
    options.review?.subscribeEngine((engine) => {
      broadcast(wss.clients, { type: 'engine', engine });
    }) ?? (() => {});

  const unsubscribeCoach =
    options.coach?.subscribe((event) => {
      broadcast(wss.clients, { type: 'coach', id: event.gameId, coach: event.coach });
    }) ?? (() => {});

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.ping();
    }
  }, 30_000);
  heartbeat.unref();

  wss.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    unsubscribeReview();
    unsubscribeCourses();
    unsubscribeProgress();
    unsubscribeEngine();
    unsubscribeCoach();
  });

  return wss;
}

/** Minimal structural view used by shutdown code; WebSocketServer satisfies it. */
interface CloseableServer {
  readonly clients: Iterable<{ terminate(): void }>;
  close(callback: () => void): void;
}

export function closeWebSocketServer(wss: CloseableServer): Promise<void> {
  for (const client of wss.clients) client.terminate();
  return new Promise((resolve) => {
    wss.close(() => {
      resolve();
    });
  });
}
