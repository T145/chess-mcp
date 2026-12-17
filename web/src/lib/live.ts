import { useSyncExternalStore } from 'react';

import type { CourseProgress, PublicCourse } from '../../../src/shared/course';
import { isRecord } from '../../../src/shared/guards';
import type {
  EngineStatus,
  PublicGame,
  ReviewState,
  WsServerMessage
} from '../../../src/shared/protocol';
import { api } from './api';
import { getLearnerId } from './learner';

export interface LiveState {
  readonly games: Readonly<Record<string, PublicGame>>;
  readonly reviews: Readonly<Record<string, ReviewState>>;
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
  courses: {},
  progress: {},
  engine: null,
  connected: false,
  loaded: false,
  coursesLoaded: false
};
const listeners = new Set<Listener>();

let socket: WebSocket | null = null;
let started = false;
let retry = 0;
let retryTimer: number | undefined;

function emit(): void {
  for (const listener of listeners) listener();
}

function setState(next: Readonly<LiveState>): void {
  state = next;
  emit();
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

  if (message.type === 'snapshot') {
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
    setState({ ...state, games, reviews });
  } else if (message.type === 'review') {
    setState({
      ...state,
      reviews: { ...state.reviews, [message.id]: message.review }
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

function scheduleReconnect(): void {
  if (!started || retryTimer !== undefined) return;
  const delay = Math.min(1_000 * 2 ** retry, 10_000);
  retry += 1;
  retryTimer = window.setTimeout(() => {
    retryTimer = undefined;
    connect();
  }, delay);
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
  socket = new WebSocket(`${protocol}//${window.location.host}/ws`);

  socket.addEventListener('open', () => {
    retry = 0;
    setState({ ...state, connected: true });
  });

  socket.addEventListener('message', (event) => {
    if (typeof event.data === 'string') handleMessage(event.data);
  });

  socket.addEventListener('close', () => {
    setState({ ...state, connected: false });
    socket = null;
    scheduleReconnect();
  });

  socket.addEventListener('error', () => {
    socket?.close();
  });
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

export function mergeGame(game: Readonly<PublicGame>): void {
  setState({ ...state, games: { ...state.games, [game.id]: game }, loaded: true });
}

export function mergeReview(review: Readonly<ReviewState>): void {
  setState({ ...state, reviews: { ...state.reviews, [review.gameId]: review } });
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
    started = false;
    if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    socket?.close();
  });
}
