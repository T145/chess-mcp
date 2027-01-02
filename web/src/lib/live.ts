import { useSyncExternalStore } from 'react';

import type { CourseProgress, PublicCourse } from '../../../src/shared/course';
import type { CoachState } from '../../../src/shared/coach';
import { isRecord } from '../../../src/shared/guards';
import type {
  EngineStatus,
  PublicGame,
  ReviewState,
  WsClientMessage,
  WsServerMessage
} from '../../../src/shared/protocol';
import { api } from './api';
import { getLearnerId } from './learner';

export interface LiveState {
  readonly games: Readonly<Record<string, PublicGame>>;
  readonly reviews: Readonly<Record<string, ReviewState>>;
  readonly coaches: Readonly<Record<string, CoachState | null>>;
  readonly courses: Readonly<Record<string, PublicCourse>>;
  readonly progress: Readonly<Record<string, CourseProgress>>;
  readonly engine: EngineStatus | null;
  readonly connected: boolean;
  readonly loaded: boolean;
  readonly coursesLoaded: boolean;
}

type Listener = () => void;

let state: LiveState = {
  games: {},
  reviews: {},
  coaches: {},
  courses: {},
  progress: {},
  engine: null,
  connected: false,
  loaded: false,
  coursesLoaded: false
};
const listeners = new Set<Listener>();

/** How soon a disconnected tab probes again; a refused localhost connect costs nothing. */
const PROBE_MS = 250;
/** Slower probes while the tab is hidden, so a background tab stays quiet. */
const HIDDEN_PROBE_MS = 2_000;
/** Liveness ping cadence, and how long a pong may take before the socket is dead. */
const PING_MS = 2_000;
const PONG_TIMEOUT_MS = 2_000;
const PING_MESSAGE = JSON.stringify({ type: 'ping' } satisfies WsClientMessage);

let socket: WebSocket | null = null;
let started = false;
let probeTimer: number | undefined;
let pingTimer: number | undefined;
let pongTimer: number | undefined;

function emit(): void {
  for (const listener of listeners) listener();
}

function setState(next: Readonly<LiveState>): void {
  state = next;
  emit();
}

/** Only notify subscribers when the indicator actually changes. */
function setConnected(connected: boolean): void {
  if (state.connected === connected) return;
  setState({ ...state, connected });
}

function toMap(games: readonly PublicGame[]): Record<string, PublicGame> {
  const map: Record<string, PublicGame> = {};
  for (const game of games) map[game.id] = game;
  return map;
}

function courseMap(courses: readonly PublicCourse[]): Record<string, PublicCourse> {
  const map: Record<string, PublicCourse> = {};
  for (const course of courses) map[course.id] = course;
  return map;
}

function isWsServerMessage(value: unknown): value is WsServerMessage {
  if (!isRecord(value) || typeof value.type !== 'string') return false;

  switch (value.type) {
    case 'hello':
      return typeof value.serverTime === 'number';
    case 'pong':
      return true;
    case 'deleted':
      return typeof value.id === 'string';
    case 'game':
      return isRecord(value.game) && typeof value.game.id === 'string';
    case 'snapshot':
      return (
        Array.isArray(value.games) &&
        value.games.every((game) => isRecord(game) && typeof game.id === 'string')
      );
    case 'review':
      return (
        typeof value.id === 'string' &&
        isRecord(value.review) &&
        typeof value.review.phase === 'string'
      );
    case 'engine':
      return isRecord(value.engine) && typeof value.engine.phase === 'string';
    case 'coach':
      return (
        typeof value.id === 'string' &&
        (value.coach === null ||
          (isRecord(value.coach) &&
            isRecord(value.coach.config) &&
            Array.isArray(value.coach.messages)))
      );
    case 'courses':
      return (
        Array.isArray(value.courses) &&
        value.courses.every((course) => isRecord(course) && typeof course.id === 'string')
      );
    case 'course':
      return isRecord(value.course) && typeof value.course.id === 'string';
    case 'course-deleted':
      return typeof value.id === 'string';
    case 'course-progress':
      return isRecord(value.progress) && typeof value.progress.courseId === 'string';
    default:
      return false;
  }
}

function handleMessage(raw: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!isWsServerMessage(parsed)) return;
  const message = parsed;

  if (message.type === 'pong') {
    clearPongDeadline();
  } else if (message.type === 'snapshot') {
    setState({ ...state, games: toMap(message.games), loaded: true });
  } else if (message.type === 'game') {
    setState({
      ...state,
      games: { ...state.games, [message.game.id]: message.game },
      loaded: true
    });
  } else if (message.type === 'deleted') {
    const games = { ...state.games };
    delete games[message.id];
    const reviews = { ...state.reviews };
    delete reviews[message.id];
    const coaches = { ...state.coaches };
    delete coaches[message.id];
    setState({ ...state, games, reviews, coaches });
  } else if (message.type === 'review') {
    setState({
      ...state,
      reviews: { ...state.reviews, [message.id]: message.review }
    });
  } else if (message.type === 'coach') {
    setState({
      ...state,
      coaches: { ...state.coaches, [message.id]: message.coach }
    });
  } else if (message.type === 'engine') {
    setState({ ...state, engine: message.engine });
  } else if (message.type === 'courses') {
    setState({ ...state, courses: courseMap(message.courses), coursesLoaded: true });
  } else if (message.type === 'course') {
    setState({
      ...state,
      courses: { ...state.courses, [message.course.id]: message.course },
      coursesLoaded: true
    });
  } else if (message.type === 'course-deleted') {
    const courses = { ...state.courses };
    delete courses[message.id];
    const progress = { ...state.progress };
    delete progress[message.id];
    setState({ ...state, courses, progress });
  } else if (message.type === 'course-progress') {
    // Progress is per learner; ignore another browser's attempts.
    if (message.progress.learnerId !== getLearnerId()) return;
    setState({
      ...state,
      progress: { ...state.progress, [message.progress.courseId]: message.progress }
    });
  }
}

function probeDelay(): number {
  return document.hidden ? HIDDEN_PROBE_MS : PROBE_MS;
}

function scheduleProbe(): void {
  if (!started || probeTimer !== undefined) return;
  probeTimer = window.setTimeout(() => {
    probeTimer = undefined;
    connect();
  }, probeDelay());
}

function clearPongDeadline(): void {
  if (pongTimer === undefined) return;
  window.clearTimeout(pongTimer);
  pongTimer = undefined;
}

function stopHeartbeat(): void {
  if (pingTimer !== undefined) {
    window.clearInterval(pingTimer);
    pingTimer = undefined;
  }
  clearPongDeadline();
}

function connect(): void {
  if (!started) return;
  if (
    socket &&
    (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
  socket = ws;

  /**
   * Drop a socket the server stopped answering on: mark the client offline at
   * once and probe again, instead of waiting for a close a hung server may
   * never send.
   */
  const drop = (): void => {
    if (socket !== ws) return;
    socket = null;
    stopHeartbeat();
    setConnected(false);
    ws.close();
    scheduleProbe();
  };

  /** One liveness ping; a missing pong within PONG_TIMEOUT_MS means the socket is dead. */
  const ping = (): void => {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(PING_MESSAGE);
    pongTimer ??= window.setTimeout(drop, PONG_TIMEOUT_MS);
  };

  const startHeartbeat = (): void => {
    stopHeartbeat();
    ping();
    pingTimer = window.setInterval(ping, PING_MS);
  };

  ws.addEventListener('open', () => {
    if (socket !== ws) return;
    setConnected(true);
    startHeartbeat();
  });

  ws.addEventListener('message', (event) => {
    if (socket !== ws) return;
    if (typeof event.data === 'string') handleMessage(event.data);
  });

  ws.addEventListener('close', () => {
    // A socket replaced by a newer attempt must not touch the shared state.
    if (socket !== ws) return;
    socket = null;
    stopHeartbeat();
    setConnected(false);
    scheduleProbe();
  });

  ws.addEventListener('error', () => {
    ws.close();
  });
}

/** Probe at once: the browser regained its network, or the tab got the user's focus. */
function reconnectNow(): void {
  if (!started) return;
  if (probeTimer !== undefined) {
    window.clearTimeout(probeTimer);
    probeTimer = undefined;
  }
  connect();
}

function reconnectWhenVisible(): void {
  if (!document.hidden) reconnectNow();
}

function sameLearner(learnerId: string): boolean {
  return getLearnerId() === learnerId;
}

/**
 * Clear progress the moment the signed-in identity changes, before any network
 * request resolves, so a previous account's progress never shows for the next
 * learner even if the refresh fails.
 */
let currentLearnerId: string = getLearnerId();

function syncLearnerIdentity(): void {
  const learnerId = getLearnerId();
  if (learnerId === currentLearnerId) return;
  currentLearnerId = learnerId;
  setState({ ...state, progress: {} });
}

/**
 * Load the course list and the current learner's progress over HTTP. Called at
 * startup and whenever the signed-in account changes, so a fresh sign-in (or
 * sign-out) swaps the progress shown for the new learner. WebSocket updates
 * still arrive live for the learner in view.
 */
export function refreshCourses(): void {
  syncLearnerIdentity();
  const learnerId = getLearnerId();
  void api
    .listCourses(learnerId)
    .then(({ courses, progress }) => {
      // The account switched while this request was in flight; its progress
      // belongs to the old learner and must not overwrite the new one.
      if (!sameLearner(learnerId)) return true;
      const nextProgress: Record<string, CourseProgress> = {};
      for (const entry of Object.values(progress ?? {})) {
        if (entry.learnerId !== learnerId) continue;
        const current = nextProgress[entry.courseId];
        if (!current || current.updatedAt <= entry.updatedAt) {
          nextProgress[entry.courseId] = entry;
        }
      }
      setState({
        ...state,
        courses: state.coursesLoaded ? state.courses : courseMap(courses),
        coursesLoaded: true,
        progress: nextProgress
      });
      return true;
    })
    .catch(() => {
      if (!state.coursesLoaded) setState({ ...state, coursesLoaded: true });
    });
}

export function startLive(): void {
  if (started) return;
  started = true;
  // Wake the probe loop on the events that usually mean the server is back.
  window.addEventListener('online', reconnectNow);
  window.addEventListener('focus', reconnectNow);
  document.addEventListener('visibilitychange', reconnectWhenVisible);
  connect();

  // The WebSocket snapshot is the primary source, but this keeps the lobby
  // useful if the socket is blocked or still connecting.
  void api
    .listGames()
    .then(({ games }) => {
      if (!state.loaded) setState({ ...state, games: toMap(games), loaded: true });
      return true;
    })
    .catch(() => {
      if (!state.loaded) setState({ ...state, loaded: true });
    });

  refreshCourses();

  void api
    .getEngine()
    .then(({ engine }) => {
      setState({ ...state, engine });
      return true;
    })
    .catch(() => {});
}

/** Stop the live connection, its probes, and its listeners. Used by HMR dispose and tests. */
export function stopLive(): void {
  started = false;
  window.removeEventListener('online', reconnectNow);
  window.removeEventListener('focus', reconnectNow);
  document.removeEventListener('visibilitychange', reconnectWhenVisible);
  if (probeTimer !== undefined) {
    window.clearTimeout(probeTimer);
    probeTimer = undefined;
  }
  stopHeartbeat();
  const current = socket;
  socket = null;
  current?.close();
  setConnected(false);
}

export function mergeGame(game: Readonly<PublicGame>): void {
  setState({ ...state, games: { ...state.games, [game.id]: game }, loaded: true });
}

export function mergeReview(review: Readonly<ReviewState>): void {
  setState({ ...state, reviews: { ...state.reviews, [review.gameId]: review } });
}

export function mergeCoach(gameId: string, coach: CoachState | null): void {
  setState({ ...state, coaches: { ...state.coaches, [gameId]: coach } });
}

export function mergeCourse(course: Readonly<PublicCourse>): void {
  setState({
    ...state,
    courses: { ...state.courses, [course.id]: course },
    coursesLoaded: true
  });
}

export function mergeCourseProgress(progress: Readonly<CourseProgress>): void {
  if (progress.learnerId !== getLearnerId()) return;
  const current = state.progress[progress.courseId];
  // A slow GET must not overwrite a newer WebSocket/attempt result.
  if (current && current.updatedAt > progress.updatedAt) return;
  setState({
    ...state,
    progress: { ...state.progress, [progress.courseId]: progress }
  });
}

export function removeCourse(id: string): void {
  const courses = { ...state.courses };
  const progress = { ...state.progress };
  delete courses[id];
  delete progress[id];
  setState({ ...state, courses, progress });
}

export function mergeEngine(engine: Readonly<EngineStatus>): void {
  setState({ ...state, engine });
}

export function removeGame(id: string): void {
  if (!state.games[id]) return;
  const games = { ...state.games };
  delete games[id];
  setState({ ...state, games });
}

export const live = {
  subscribe: (listener: Listener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: (): LiveState => state
};

export function useLive(): LiveState {
  return useSyncExternalStore(live.subscribe, live.getSnapshot, live.getSnapshot);
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stopLive();
  });
}
