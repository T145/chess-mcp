import type { BoardCatalogResponse } from '../../../src/shared/boardTypes';
import type { PieceThemeCatalogResponse } from '../../../src/shared/pieceThemes';
import type {
  CourseProgressResponse,
  CourseResponse,
  CreateCourseRequest,
  CreateCourseResponse,
  CourseListResponse,
  QuizAnswerRequest,
  QuizAnswerResult,
  ReadLessonRequest,
  StepAttemptRequest,
  StepAttemptResult
} from '../../../src/shared/course';
import type {
  BotSeatRequest,
  ChessPlatform,
  Color,
  CreateGameColor,
  CreateGameResponse,
  DrawAction,
  EngineStatus,
  ImportGamesResponse,
  JoinGameResponse,
  MoveInput,
  OpeningStatus,
  PlatformGameListResponse,
  PreferencesResponse,
  ProfileResponse,
  PublicGame,
  PublicProfile,
  ReviewState,
  SessionResponse,
  SigninRequest,
  SigninResponse,
  SignupRequest,
  SignupResponse,
  SwapSeatsResponse,
  UpdatePreferencesRequest,
  UpdateProfileRequest
} from '../../../src/shared/protocol';
import type {
  PuzzleAttemptRequest,
  PuzzleAttemptResult,
  PuzzleQuery,
  PuzzleRatingResponse,
  PuzzleStats,
  PuzzleStatsResponse,
  PuzzleStatus,
  PuzzleView
} from '../../../src/shared/puzzles';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const body = init?.body;
  if (body !== undefined && body !== null && body !== '' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...init,
    headers
  });

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const message =
      data !== null && data !== undefined && typeof data === 'object' && 'error' in data
        ? String(data.error)
        : `Request failed (${response.status})`;
    throw new Error(message);
  }

  // The API is same-origin; its response shapes are defined by the server.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- untyped JSON is the boundary contract
  return data as T;
}

/** Treat the empty token used for account seats as "no token" (cookie auth). */
function requestToken(token: string | undefined): string | undefined {
  if (token === undefined || token.length === 0) return undefined;
  return token;
}

export const api = {
  getSession(): Promise<SessionResponse> {
    return request('/api/auth/session', { cache: 'no-store' });
  },

  signup(body: Readonly<SignupRequest>): Promise<SignupResponse> {
    return request('/api/auth/signup', { method: 'POST', body: JSON.stringify(body) });
  },

  signin(body: Readonly<SigninRequest>): Promise<SigninResponse> {
    return request('/api/auth/signin', { method: 'POST', body: JSON.stringify(body) });
  },

  signout(): Promise<{ ok: true }> {
    return request('/api/auth/signout', { method: 'POST' });
  },

  /** The signed-in account's saved display preferences. */
  getPreferences(): Promise<PreferencesResponse> {
    return request('/api/preferences', { cache: 'no-store' });
  },

  /** Save the signed-in account's display preferences. */
  updatePreferences(body: Readonly<UpdatePreferencesRequest>): Promise<PreferencesResponse> {
    return request('/api/preferences', { method: 'PUT', body: JSON.stringify(body) });
  },

  listGames(): Promise<{ games: PublicGame[] }> {
    return request('/api/games');
  },

  getGame(id: string): Promise<{ game: PublicGame }> {
    return request(`/api/games/${encodeURIComponent(id)}`);
  },

  /** Fill in ratings and clocks for a legacy imported game from its platform listing. */
  refreshGameMetadata(id: string): Promise<{ game: PublicGame }> {
    return request(`/api/games/${encodeURIComponent(id)}/refresh`, { method: 'POST' });
  },

  createGame(
    body: Readonly<{
      name: string;
      color: CreateGameColor;
      timeControl?: string | null;
      profileToken?: string | null;
      bot?: BotSeatRequest | null;
      bots?: readonly BotSeatRequest[] | null;
    }>
  ): Promise<CreateGameResponse> {
    return request('/api/games', { method: 'POST', body: JSON.stringify(body) });
  },

  joinGame(
    id: string,
    body: Readonly<{ name: string; seat: Color; profileToken?: string | null }>
  ): Promise<JoinGameResponse> {
    return request(`/api/games/${encodeURIComponent(id)}/join`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },

  getProfile(id: string): Promise<ProfileResponse> {
    return request(`/api/profiles/${encodeURIComponent(id)}`);
  },

  /** Profile card data for a game seat: no game list, just identity and links. */
  getProfileSummary(id: string): Promise<{ profile: PublicProfile }> {
    return request(`/api/profiles/${encodeURIComponent(id)}/summary`, { cache: 'no-store' });
  },

  /** Change the signed-in account's display name and/or avatar. */
  updateProfile(
    id: string,
    body: Readonly<UpdateProfileRequest>
  ): Promise<{ profile: PublicProfile }> {
    return request(`/api/profiles/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body)
    });
  },

  /** Link a Chess.com or Lichess account and read its rating and avatar. */
  linkProfile(
    id: string,
    platform: ChessPlatform,
    username: string
  ): Promise<{ profile: PublicProfile }> {
    return request(`/api/profiles/${encodeURIComponent(id)}/links`, {
      method: 'POST',
      body: JSON.stringify({ platform, username })
    });
  },

  /** Remove a linked platform account from the profile. */
  unlinkProfile(id: string, platform: ChessPlatform): Promise<{ profile: PublicProfile }> {
    return request(
      `/api/profiles/${encodeURIComponent(id)}/links/${encodeURIComponent(platform)}`,
      { method: 'DELETE' }
    );
  },

  /** Finished games on a linked platform account, for the import menu. */
  listPlatformGames(
    id: string,
    platform: ChessPlatform,
    count: number
  ): Promise<PlatformGameListResponse> {
    const query = new URLSearchParams({ platform, count: String(count) });
    return request(`/api/profiles/${encodeURIComponent(id)}/platform-games?${query}`);
  },

  /**
   * Import recent finished games from a linked platform account, or only the
   * chosen platform game ids.
   */
  importGames(
    id: string,
    platform: ChessPlatform,
    count?: number,
    games?: readonly string[]
  ): Promise<ImportGamesResponse> {
    return request(`/api/profiles/${encodeURIComponent(id)}/import`, {
      method: 'POST',
      body: JSON.stringify({ platform, count, games })
    });
  },

  swapSeats(id: string, token?: string): Promise<SwapSeatsResponse> {
    return request(`/api/games/${encodeURIComponent(id)}/swap-seats`, {
      method: 'POST',
      body: JSON.stringify({ token: requestToken(token) })
    });
  },

  move(
    id: string,
    move: Readonly<MoveInput>,
    token?: string,
    note?: string
  ): Promise<{ game: PublicGame }> {
    return request(`/api/games/${encodeURIComponent(id)}/moves`, {
      method: 'POST',
      body: JSON.stringify({ move, token: requestToken(token), note })
    });
  },

  draw(
    id: string,
    action: DrawAction,
    token?: string,
    seat?: Color
  ): Promise<{ game: PublicGame }> {
    return request(`/api/games/${encodeURIComponent(id)}/draw`, {
      method: 'POST',
      body: JSON.stringify({ action, token: requestToken(token), seat })
    });
  },

  resign(id: string, token?: string, seat?: Color): Promise<{ game: PublicGame }> {
    return request(`/api/games/${encodeURIComponent(id)}/resign`, {
      method: 'POST',
      body: JSON.stringify({ token: requestToken(token), seat })
    });
  },

  deleteGame(id: string): Promise<{ ok: true }> {
    return request(`/api/games/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  getEngine(): Promise<{ engine: EngineStatus }> {
    return request('/api/engine');
  },

  getPieceThemes(): Promise<PieceThemeCatalogResponse> {
    return request('/api/piece-themes', { cache: 'no-store' });
  },

  /** Board textures and drop backdrops; square colours arrive with the catalog. */
  getBoards(): Promise<BoardCatalogResponse> {
    return request('/api/boards', { cache: 'no-store' });
  },

  getOpenings(): Promise<{ openings: OpeningStatus }> {
    return request('/api/openings', { cache: 'no-store' });
  },

  /** Raw book text; null while the server is still downloading it. */
  async getOpeningsBook(): Promise<string | null> {
    const response = await fetch('/api/openings/book', { cache: 'no-cache' });
    if (response.status === 503) return null;
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    return response.text();
  },

  installOpenings(): Promise<{ openings: OpeningStatus }> {
    return request('/api/openings/install', { method: 'POST' });
  },

  getPuzzles(): Promise<{ puzzles: PuzzleStatus }> {
    return request('/api/puzzles', { cache: 'no-store' });
  },

  /** The signed-in account's puzzle rating; null when signed out or unavailable. */
  getPuzzleRating(): Promise<PuzzleRatingResponse> {
    return request('/api/puzzles/rating', { cache: 'no-store' });
  },

  /** The signed-in account's puzzle counters; null when signed out or none stored yet. */
  getPuzzleStats(): Promise<PuzzleStatsResponse> {
    return request('/api/puzzles/stats', { cache: 'no-store' });
  },

  /** Seed the signed-in account's counters from this browser's local ones. */
  adoptPuzzleStats(body: Readonly<PuzzleStats>): Promise<PuzzleStatsResponse> {
    return request('/api/puzzles/stats', { method: 'PUT', body: JSON.stringify(body) });
  },

  /** Zero the signed-in account's puzzle counters. */
  resetPuzzleStats(): Promise<PuzzleStatsResponse> {
    return request('/api/puzzles/stats/reset', { method: 'POST' });
  },

  installPuzzles(): Promise<{ puzzles: PuzzleStatus }> {
    return request('/api/puzzles/install', { method: 'POST' });
  },

  /** A random puzzle near a rating and/or carrying a Lichess theme. */
  nextPuzzle(query: Readonly<PuzzleQuery> = {}): Promise<{ puzzle: PuzzleView | null }> {
    const params = new URLSearchParams();
    if (query.rating !== undefined) params.set('rating', String(query.rating));
    if (query.theme) params.set('theme', query.theme);
    const search = params.toString();
    return request(`/api/puzzles/next${search.length > 0 ? `?${search}` : ''}`);
  },

  attemptPuzzle(id: string, body: Readonly<PuzzleAttemptRequest>): Promise<PuzzleAttemptResult> {
    return request(`/api/puzzles/${encodeURIComponent(id)}/attempt`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },

  installEngine(): Promise<{ engine: EngineStatus }> {
    return request('/api/engine/install', { method: 'POST' });
  },

  getReview(id: string): Promise<{ review: ReviewState }> {
    return request(`/api/games/${encodeURIComponent(id)}/review`);
  },

  startReview(id: string): Promise<{ review: ReviewState }> {
    return request(`/api/games/${encodeURIComponent(id)}/review`, { method: 'POST' });
  },

  /** Raw opening catalog text; null while the server is still building it. */
  async getOpeningsCatalog(): Promise<string | null> {
    const response = await fetch('/api/openings/catalog', { cache: 'no-cache' });
    if (response.status === 503) return null;
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    return response.text();
  },

  listCourses(learnerId?: string): Promise<CourseListResponse> {
    const query = learnerId ? `?${new URLSearchParams({ learnerId }).toString()}` : '';
    return request(`/api/courses${query}`);
  },

  getCourse(id: string): Promise<CourseResponse> {
    return request(`/api/courses/${encodeURIComponent(id)}`);
  },

  createCourse(body: Readonly<CreateCourseRequest>): Promise<CreateCourseResponse> {
    return request('/api/courses', { method: 'POST', body: JSON.stringify(body) });
  },

  publishCourse(id: string, token: string): Promise<CourseResponse> {
    return request(`/api/courses/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: JSON.stringify({ token })
    });
  },

  deleteCourse(id: string): Promise<{ ok: true }> {
    return request(`/api/courses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  getCourseProgress(id: string, learnerId: string): Promise<CourseProgressResponse> {
    const query = new URLSearchParams({ learnerId }).toString();
    return request(`/api/courses/${encodeURIComponent(id)}/progress?${query}`);
  },

  attemptStep(
    id: string,
    lessonId: string,
    body: Readonly<StepAttemptRequest>
  ): Promise<StepAttemptResult> {
    return request(
      `/api/courses/${encodeURIComponent(id)}/lessons/${encodeURIComponent(lessonId)}/attempt`,
      { method: 'POST', body: JSON.stringify(body) }
    );
  },

  /** Mark an informational lesson as read, which completes it. */
  readLesson(
    id: string,
    lessonId: string,
    body: Readonly<ReadLessonRequest>
  ): Promise<CourseProgressResponse> {
    return request(
      `/api/courses/${encodeURIComponent(id)}/lessons/${encodeURIComponent(lessonId)}/read`,
      { method: 'POST', body: JSON.stringify(body) }
    );
  },

  answerQuiz(
    id: string,
    quizId: string,
    body: Readonly<QuizAnswerRequest>
  ): Promise<QuizAnswerResult> {
    return request(
      `/api/courses/${encodeURIComponent(id)}/quizzes/${encodeURIComponent(quizId)}/answer`,
      { method: 'POST', body: JSON.stringify(body) }
    );
  }
};
