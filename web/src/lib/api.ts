import type {
  AnalysisRequest,
  AnalysisResponse,
  PositionAnalysis
} from '../../../src/shared/analysis';
import type {
  AttachCoachRequest,
  CoachMessageRequest,
  CoachResponse
} from '../../../src/shared/coach';
import type {
  AnalysisCollectionListResponse,
  AnalysisCollectionResponse,
  CreateAnalysisRequest,
  SavedAnalysisListResponse,
  SavedAnalysisResponse,
  UpdateAnalysisRequest
} from '../../../src/shared/analysisLibrary';
import type { BoardCatalogResponse } from '../../../src/shared/boardTypes';
import type { ExplorerResponse } from '../../../src/shared/explorer';
import type { TablebaseResponse } from '../../../src/shared/tablebase';
import { isRecord } from '../../../src/shared/guards';
import type { PieceThemeCatalogResponse } from '../../../src/shared/pieceThemes';
import type { OverviewResponse } from '../../../src/shared/overview';
import type { TrainingPlanResponse } from '../../../src/shared/training';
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
  ChessComPuzzleResponse,
  DailyPuzzleCalendarResponse,
  PuzzleAttemptRequest,
  PuzzleAttemptResult,
  PuzzleHintResponse,
  PuzzleHistoryResponse,
  PuzzleQuery,
  PuzzleRatingResponse,
  PuzzleStats,
  PuzzleStatsResponse,
  PuzzleStatus,
  PuzzleView
} from '../../../src/shared/puzzles';

/** Build an Error from a failed response, preferring the API's `{ error }` text. */
async function responseError(response: Response): Promise<Error> {
  const text = await response.text();
  let message = `Request failed (${response.status})`;
  if (text) {
    try {
      const data: unknown = JSON.parse(text);
      if (isRecord(data) && typeof data.error === 'string' && data.error.length > 0) {
        message = data.error;
      }
    } catch {
      // Not JSON: keep the status message.
    }
  }
  return new Error(message);
}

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
  if (!response.ok) throw await responseError(response);

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  // The API is same-origin; its response shapes are defined by the server.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- untyped JSON is the boundary contract
  return data as T;
}

/** True for one streamed analysis line: enough shape to read as a snapshot. */
function isAnalysisResponse(value: unknown): value is AnalysisResponse {
  if (!isRecord(value) || !isRecord(value.analysis)) return false;
  const { analysis } = value;
  return (
    typeof analysis.fen === 'string' &&
    typeof analysis.turn === 'string' &&
    typeof analysis.depth === 'number' &&
    Array.isArray(analysis.lines)
  );
}

/** Parse each NDJSON line of a streamed analysis response as it arrives. */
async function readAnalysisStream(
  response: Response,
  onUpdate: (analysis: PositionAnalysis) => void
): Promise<void> {
  if (response.body === null) throw new Error('The analysis stream was empty.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const emit = (line: string): void => {
    const trimmed = line.trim();
    if (trimmed.length === 0) return;
    const parsed: unknown = JSON.parse(trimmed);
    if (isAnalysisResponse(parsed)) onUpdate(parsed.analysis);
  };

  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- the stream is read in order
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      emit(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  }
  buffer += decoder.decode();
  emit(buffer);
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
      fen?: string | null;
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

  /**
   * The signed-in account's player overview from a linked platform account
   * (the first link when `platform` is omitted). `refresh` bypasses the cache.
   */
  getOverview(platform?: ChessPlatform, refresh = false): Promise<OverviewResponse> {
    const params = new URLSearchParams();
    if (platform !== undefined) params.set('platform', platform);
    if (refresh) params.set('refresh', '1');
    const query = params.toString();
    return request(`/api/overview${query.length > 0 ? `?${query}` : ''}`, { cache: 'no-store' });
  },

  /**
   * The signed-in account's personalized training plan from a linked platform
   * account (the first link when `platform` is omitted).
   */
  getTrainingPlan(platform?: ChessPlatform, refresh = false): Promise<TrainingPlanResponse> {
    const params = new URLSearchParams();
    if (platform !== undefined) params.set('platform', platform);
    if (refresh) params.set('refresh', '1');
    const query = params.toString();
    return request(`/api/training-plan${query.length > 0 ? `?${query}` : ''}`, {
      cache: 'no-store'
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

  /** The coach attached to a game, or null when there is none. */
  getCoach(id: string, token?: string): Promise<CoachResponse> {
    const query = token ? `?${new URLSearchParams({ token }).toString()}` : '';
    return request(`/api/games/${encodeURIComponent(id)}/coach${query}`, { cache: 'no-store' });
  },

  /** Attach or replace a game's coach on the player's side. */
  attachCoach(id: string, body: Readonly<AttachCoachRequest>): Promise<CoachResponse> {
    return request(`/api/games/${encodeURIComponent(id)}/coach`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },

  /** Remove the coach and its transcript from a game. */
  removeCoach(id: string, token?: string): Promise<CoachResponse> {
    return request(`/api/games/${encodeURIComponent(id)}/coach`, {
      method: 'DELETE',
      body: JSON.stringify({ token: requestToken(token) })
    });
  },

  /** Send a chat message from the player to the attached coach. */
  sendCoachMessage(id: string, body: Readonly<CoachMessageRequest>): Promise<CoachResponse> {
    return request(`/api/games/${encodeURIComponent(id)}/coach/messages`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },

  /**
   * Search one position on the analysis board's engine. The server streams a
   * snapshot per depth step through `onUpdate`; abort `signal` stops the search.
   */
  async analyzePosition(
    body: Readonly<AnalysisRequest>,
    onUpdate: (analysis: PositionAnalysis) => void,
    signal: Readonly<AbortSignal>
  ): Promise<void> {
    const response = await fetch('/api/analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });
    if (!response.ok) throw await responseError(response);
    await readAnalysisStream(response, onUpdate);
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

  /** Master-database and saved-game statistics for a position. */
  getExplorer(fen: string, source?: 'masters' | 'local'): Promise<ExplorerResponse> {
    const params = new URLSearchParams({ fen });
    if (source !== undefined) params.set('source', source);
    return request(`/api/explorer?${params.toString()}`, { cache: 'no-store' });
  },

  /** Saved analysis lines, most recently updated first. */
  listAnalyses(): Promise<SavedAnalysisListResponse> {
    return request('/api/analyses', { cache: 'no-store' });
  },

  /** Save the current analysis line; the server canonicalises its moves. */
  createAnalysis(body: Readonly<CreateAnalysisRequest>): Promise<SavedAnalysisResponse> {
    return request('/api/analyses', { method: 'POST', body: JSON.stringify(body) });
  },

  /** Rename (or otherwise update) a saved analysis. */
  updateAnalysis(
    id: string,
    body: Readonly<UpdateAnalysisRequest>
  ): Promise<SavedAnalysisResponse> {
    return request(`/api/analyses/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body)
    });
  },

  /** Delete a saved analysis. */
  deleteAnalysis(id: string): Promise<{ ok: true }> {
    return request(`/api/analyses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  /** Library collections with their analysis counts. */
  listCollections(): Promise<AnalysisCollectionListResponse> {
    return request('/api/analysis-collections', { cache: 'no-store' });
  },

  /** Create a library collection. */
  createCollection(name: string): Promise<AnalysisCollectionResponse> {
    return request('/api/analysis-collections', {
      method: 'POST',
      body: JSON.stringify({ name })
    });
  },

  /** Rename a library collection. */
  renameCollection(id: string, name: string): Promise<AnalysisCollectionResponse> {
    return request(`/api/analysis-collections/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name })
    });
  },

  /** Delete a library collection; its analyses become uncollected. */
  deleteCollection(id: string): Promise<{ ok: true }> {
    return request(`/api/analysis-collections/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  /** Endgame tablebase probe for a position with seven pieces or fewer. */
  getTablebase(fen: string): Promise<TablebaseResponse> {
    return request(`/api/tablebase?${new URLSearchParams({ fen }).toString()}`, {
      cache: 'no-store'
    });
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

  /** The signed-in account's recent settled attempts, newest first. */
  getPuzzleHistory(limit = 20): Promise<PuzzleHistoryResponse> {
    const query = new URLSearchParams({ limit: String(limit) });
    return request(`/api/puzzles/history?${query.toString()}`, { cache: 'no-store' });
  },

  /** Clear the signed-in account's attempt history. */
  clearPuzzleHistory(): Promise<PuzzleHistoryResponse> {
    return request('/api/puzzles/history', { method: 'DELETE' });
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

  /**
   * Chess.com's daily puzzle for a date (default today), stored locally so
   * attempts can be checked. `refresh` re-fetches today's puzzle.
   */
  getDailyPuzzle(
    options: Readonly<{ date?: string; refresh?: boolean }> = {}
  ): Promise<ChessComPuzzleResponse> {
    const params = new URLSearchParams();
    if (options.date) params.set('date', options.date);
    if (options.refresh) params.set('refresh', '1');
    const query = params.toString();
    return request(`/api/puzzles/daily${query.length > 0 ? `?${query}` : ''}`);
  },

  /** Stored Chess.com daily puzzles with the signed-in account's check marks. */
  getDailyCalendar(): Promise<DailyPuzzleCalendarResponse> {
    return request('/api/puzzles/daily/calendar', { cache: 'no-store' });
  },

  /** A random past Chess.com puzzle, fetched and stored on every call. */
  getRandomPuzzle(): Promise<ChessComPuzzleResponse> {
    return request('/api/puzzles/random');
  },

  attemptPuzzle(id: string, body: Readonly<PuzzleAttemptRequest>): Promise<PuzzleAttemptResult> {
    return request(`/api/puzzles/${encodeURIComponent(id)}/attempt`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },

  /** A progressive hint for the solver move at `step`; recorded for the rating penalty. */
  puzzleHint(id: string, step: number): Promise<PuzzleHintResponse> {
    return request(`/api/puzzles/${encodeURIComponent(id)}/hint`, {
      method: 'POST',
      body: JSON.stringify({ step })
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
