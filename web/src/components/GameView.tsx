import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  Color,
  DrawAction,
  MoveInput,
  MoveQuality,
  PublicGame
} from '../../../src/shared/protocol';
import { readMaterial } from '../../../src/shared/material';
import {
  bookForMoves,
  bookMoveFor,
  deepestOpening,
  fenAfterPly,
  firstBookDeviationPly,
  lastBookPly
} from '../../../src/shared/openings';
import { describeTimeControl, remainingMs } from '../../../src/shared/timeControl';
import { api } from '../lib/api';
import {
  GAME_MODE,
  buildPreviewLine,
  createPreviewMode,
  resolveBoardView,
  reviewMode,
  type BoardMode
} from '../lib/boardMode';
import { saveCourseToken } from '../lib/courseAuth';
import { courseFromGame } from '../lib/gameCourse';
import { mergeCourse, mergeEngine, mergeGame, mergeReview, removeGame, useLive } from '../lib/live';
import { loadOpeningsBook, useOpeningBook } from '../lib/openings';
import { drawSeatFor, fenAtPly, opposite, seatIdentity, statusHint } from '../lib/gameView';
import { getPlayerName, saveIdentity, type PlayerIdentity } from '../lib/player';
import { useSeatProfiles } from '../lib/seatProfiles';
import { useAsyncAction } from '../lib/useAsyncAction';
import { useBoardOrientation } from '../lib/useBoardOrientation';
import { useCopyToClipboard } from '../lib/useCopyToClipboard';
import { useFitSquare, useMeasuredHeight } from '../lib/useFitSquare';
import { useMediaQuery } from '../lib/useMediaQuery';
import type { StoredAccount } from '../lib/account';
import { navigate } from '../lib/router';
import { bestMoveArrow } from '../lib/review';
import { activeColor, describeStatus, resultLabel, seatLabel } from '../lib/status';
import { Board } from './Board';
import { CopyButton } from './CopyButton';
import { DeleteButton } from './DeleteButton';
import { Dialog } from './Dialog';
import { EvalBar, EVAL_BAR_WIDTH } from './EvalBar';
import { FlipIcon, FlagIcon, GraduationCapIcon, HandshakeIcon, PlusIcon, SwapIcon } from './Icons';
import { InvitePanel } from './InvitePanel';
import { MoveControls } from './MoveControls';
import { MoveList } from './MoveList';
import { MissPreview } from './MissPreview';
import { OpeningLabel } from './OpeningLabel';
import { PanelTabs, type PanelTab } from './PanelTabs';
import { PlayerCard } from './PlayerCard';
import { ReviewPanel } from './ReviewPanel';
import { ErrorBanner, NotFoundState, ViewSkeleton } from './ViewState';

type SidePanelTab = 'moves' | 'review' | 'info';

/** Gap between the eval bar and the board, reserved with the bar when fitting. */
const EVAL_BAR_GAP = 6;

function DetailRow({
  label,
  value,
  mono = false
}: Readonly<{ label: string; value: string; mono?: boolean }>) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0">{label}</dt>
      <dd
        className={`min-w-0 truncate text-right text-ink ${mono ? 'font-mono text-[11px]' : ''}`}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

export function GameView({
  gameId,
  account
}: Readonly<{ gameId: string; account: StoredAccount | null }>) {
  const { games, loaded } = useLive();
  const game = games[gameId];

  if (!game) {
    if (!loaded) return <ViewSkeleton />;
    return (
      <NotFoundState
        title="Game not found"
        description="The game may have been deleted, or the server was restarted (games are in memory)."
        to="/"
        action="Back to games"
      />
    );
  }

  return <GameSession key={game.id} game={game} gameId={gameId} account={account} />;
}

function GameSession({
  game,
  gameId,
  account
}: Readonly<{ game: PublicGame; gameId: string; account: StoredAccount | null }>) {
  const { reviews, engine } = useLive();
  const openingBook = useOpeningBook();
  const seatProfiles = useSeatProfiles(game);
  const reviewState = reviews[gameId] ?? null;
  const review = reviewState?.review ?? null;
  const [selectedPly, setSelectedPly] = useState<number | null>(null);
  /** 1-based move in the selected miss's engine line shown on the board. */
  const [previewStep, setPreviewStep] = useState<number | null>(null);
  // With no explicit selection, annotate the final move (as Chess.com does).
  const reviewPly = selectedPly ?? (review ? review.moves.length : null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [identity, setIdentity] = useState<PlayerIdentity | null>(() =>
    seatIdentity(game, gameId, account)
  );
  const { orientation, setOrientation, flip } = useBoardOrientation(identity?.seat ?? 'white');
  const { busy, error, run } = useAsyncAction();
  const { copiedKey, copy } = useCopyToClipboard();
  const copied = copiedKey !== null;
  const [tab, setTab] = useState<SidePanelTab>('moves');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [generatingCourse, setGeneratingCourse] = useState(false);
  const evalCp = review
    ? (review.evalGraph[selectedPly ?? review.evalGraph.length - 1] ?? null)
    : null;
  // The board is fitted to the column minus the two player cards, so the cards
  // hug it instead of being pinned to the top and bottom of a tall viewport.
  // Each card wrapper carries its own gap, so the measured heights are exactly
  // the room the board must leave for them. Only `lg` and up pins the column to
  // the viewport height; on a phone the page scrolls, so the board keeps the
  // full width instead of shrinking to reserve space for the cards.
  const [topCardRef, topCardHeight] = useMeasuredHeight();
  const [bottomCardRef, bottomCardHeight] = useMeasuredHeight();
  const pinnedToViewport = useMediaQuery('(min-width: 64rem)');
  // The reserve is everything the board shares its row and column with, so the
  // fitted size is what actually remains: the eval bar and its gap beside the
  // board, and the two player cards above and below it.
  const { ref: boardSlotRef, size: boardSize } = useFitSquare(
    evalCp === null ? 0 : EVAL_BAR_WIDTH + EVAL_BAR_GAP,
    pinnedToViewport ? topCardHeight + bottomCardHeight : 0
  );

  /** Run a game mutation, merging the updated game into the live store. */
  const runGame = useCallback(
    (action: () => Promise<{ game: PublicGame }>): void => {
      void run(async () => {
        const result = await action();
        mergeGame(result.game);
      });
    },
    [run]
  );

  const mySeat = identity?.seat ?? null;
  const hotseat = game.seats.white.kind === 'open' && game.seats.black.kind === 'open';
  const selectedReviewMove = selectedPly === null ? null : (review?.moves[selectedPly - 1] ?? null);
  const selectedMiss = selectedReviewMove?.quality === 'miss' ? selectedReviewMove : null;
  const previewLine = useMemo(
    () => (selectedMiss === null ? [] : buildPreviewLine(game, selectedMiss)),
    [game, selectedMiss]
  );
  const boardMode = useMemo<BoardMode>(() => {
    if (selectedMiss && previewStep !== null) {
      const preview = createPreviewMode(selectedMiss, previewLine, previewStep);
      if (preview) return preview;
    }
    return selectedPly === null ? GAME_MODE : reviewMode(selectedPly);
  }, [previewLine, previewStep, selectedMiss, selectedPly]);
  const boardView = useMemo(() => resolveBoardView(game, boardMode), [boardMode, game]);
  const previewing = boardMode.kind === 'preview';
  const isReviewing = boardMode.kind !== 'game';
  const canMove =
    game.status.phase === 'playing' &&
    !isReviewing &&
    (mySeat === game.turn || (hotseat && mySeat === null));
  const isSpectator = mySeat === null && !hotseat;
  const turnColor = activeColor(game);
  const topColor: Color = orientation === 'white' ? 'black' : 'white';
  const bottomColor: Color = opposite(topColor);
  /** The account card data for a seat, falling back to the signed-in cache. */
  const profileFor = (color: Color) => {
    const id = game.seats[color].profileId;
    if (!id) return null;
    const loaded = seatProfiles[id];
    if (loaded) return loaded;
    return account?.id === id ? account : null;
  };
  const displayFen = boardView.fen;
  const displayMoves = boardView.moves;
  const displayLastMove = boardView.lastMove;
  const material = useMemo(
    () => readMaterial(displayFen, displayMoves),
    [displayFen, displayMoves]
  );
  const bookPlies = useMemo(
    () => (openingBook ? bookForMoves(game.initialFen, game.moves, openingBook) : []),
    [openingBook, game.initialFen, game.moves]
  );
  const opening = useMemo(() => deepestOpening(bookPlies), [bookPlies]);
  const openingFen = useMemo(() => {
    const ply = opening ? lastBookPly(bookPlies) : null;
    return ply === null ? null : fenAfterPly(game.initialFen, game.moves, ply);
  }, [bookPlies, game.initialFen, game.moves, opening]);
  const qualities = useMemo(() => {
    const map: Partial<Record<number, MoveQuality>> = {};
    // Labels come from the finished-game review only: seeding "book" from the
    // opening dataset would announce theory moves while the game is still live.
    if (review) for (const move of review.moves) map[move.ply] = move.quality;
    return map;
  }, [review]);
  const displayedQuality = useMemo(() => {
    if (!review || reviewPly === null || reviewPly < 1) return null;
    return review.moves[reviewPly - 1]?.quality ?? null;
  }, [review, reviewPly]);
  // When the game leaves theory, point at what the book expected instead.
  const shownPly = selectedPly ?? game.moves.length;
  const deviationPly = useMemo(
    () => (openingBook && bookPlies.length > 0 ? firstBookDeviationPly(bookPlies) : null),
    [openingBook, bookPlies]
  );
  const bookArrow = useMemo(() => {
    // Theory continuations are review-only; drawing them mid-game would tell the
    // player on move which book move the position calls for.
    if (game.status.phase === 'playing') return null;
    if (!openingBook || deviationPly === null || shownPly !== deviationPly) return null;
    const continuation = bookMoveFor(fenAtPly(game, deviationPly - 1), openingBook);
    if (!continuation) return null;
    return { from: continuation.uci.slice(0, 2), to: continuation.uci.slice(2, 4) };
  }, [game, openingBook, deviationPly, shownPly]);
  // The book arrow replaces the engine arrow on the deviating ply; two arrows
  // pointing at different "should have played" moves would be confusing.
  const bestArrow = useMemo(
    () => (bookArrow ? null : bestMoveArrow(review, reviewPly)),
    [bookArrow, review, reviewPly]
  );
  // Colors can only be exchanged before the first move, and only by a seated player.
  const canSwapColors =
    identity !== null && game.status.phase === 'playing' && game.moves.length === 0;

  // Load a saved review when the finished game page opens, and keep the engine
  // status fresh even if the WebSocket is not available.
  useEffect(() => {
    if (game.status.phase === 'playing') return () => {};
    let active = true;
    void api
      .getReview(game.id)
      .then(({ review: loaded }) => {
        if (active) mergeReview(loaded);
        return true;
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [game.id, game.status.phase]);

  useEffect(() => {
    // Retry while the first-boot download may still be running.
    if (openingBook) return;
    void loadOpeningsBook();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new ply re-checks a first-boot download
  }, [game.moves.length, openingBook]);

  useEffect(() => {
    if (engine) return () => {};
    let active = true;
    void api
      .getEngine()
      .then(({ engine: loaded }) => {
        if (active) mergeEngine(loaded);
        return true;
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [engine]);

  // Tick locally between server updates so the running clock counts down; the
  // server remains the authority on flag falls.
  const clock = game.clock;
  const clockRunning = clock !== null && game.status.phase === 'playing';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!clockRunning) return () => {};
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [clockRunning]);

  /** Live clock while playing, or the recorded bank after the reviewed move. */
  const displayClockMs = (color: Color): number | null => {
    const gameClock = game.clock;
    if (!gameClock) return null;
    if (!isReviewing || selectedPly === null) return remainingMs(gameClock, color, now);
    if (selectedPly === 0) return gameClock.baseMs;
    const snapshot = game.moves[selectedPly - 1]?.clocks;
    if (!snapshot) return remainingMs(gameClock, color, now);
    return color === 'white' ? snapshot.whiteMs : snapshot.blackMs;
  };

  const makeMove = useCallback(
    (move: Readonly<MoveInput>): void => {
      runGame(() => api.move(game.id, move, identity?.token));
    },
    [game.id, identity?.token, runGame]
  );

  const join = useCallback(
    (seat: Color): void => {
      runGame(async () => {
        const result = await api.joinGame(game.id, {
          name: account?.name ?? getPlayerName(),
          seat
        });
        const next = { seat, token: result.token };
        saveIdentity(game.id, next);
        setIdentity(next);
        setOrientation(seat);
        return result;
      });
    },
    [account?.name, game.id, runGame, setOrientation]
  );

  const swapColors = useCallback((): void => {
    if (!identity) return;
    const { token } = identity;
    void run(async () => {
      const result = await api.swapSeats(game.id, token);
      const next = { seat: result.seat, token };
      saveIdentity(game.id, next);
      setIdentity(next);
      setOrientation(result.seat);
      mergeGame(result.game);
    });
  }, [game.id, identity, run, setOrientation]);

  const draw = useCallback(
    (action: DrawAction): void => {
      const seat = drawSeatFor(game.turn, game.drawOffer, hotseat, action);
      runGame(() => api.draw(game.id, action, identity?.token, seat));
    },
    [game.drawOffer, game.id, game.turn, hotseat, identity?.token, runGame]
  );

  const resign = useCallback((): void => {
    if (!window.confirm('Resign this game?')) return;
    runGame(() => api.resign(game.id, identity?.token));
  }, [game.id, identity?.token, runGame]);

  const analyzeGame = useCallback((): void => {
    setReviewBusy(true);
    void run(async () => {
      const { review: started } = await api.startReview(game.id);
      mergeReview(started);
    }).finally(() => {
      setReviewBusy(false);
    });
  }, [game.id, run]);

  const retryEngine = useCallback((): void => {
    setReviewBusy(true);
    void run(async () => {
      const installed = await api.installEngine();
      mergeEngine(installed.engine);
      const queued = await api.startReview(game.id);
      mergeReview(queued.review);
    }).finally(() => {
      setReviewBusy(false);
    });
  }, [game.id, run]);

  const selectPly = useCallback((ply: number | null): void => {
    setSelectedPly(ply);
    setPreviewStep(null);
  }, []);

  /** Toggle a variation move on the board; selecting it again exits preview. */
  const selectPreviewStep = useCallback((step: number): void => {
    setPreviewStep((current) => (current === step ? null : step));
  }, []);

  const deleteGame = useCallback((): void => {
    if (!window.confirm('Delete this game for everyone?')) return;
    void run(async () => {
      await api.deleteGame(game.id);
      removeGame(game.id);
      navigate('/');
    });
  }, [game.id, run]);

  const handleCopyPgn = useCallback((): void => {
    void copy(game.pgn);
  }, [copy, game.pgn]);

  /**
   * Seed a draft course from this game: its opening line, the seat the viewer
   * plays, and a description of the game for the authoring agent to build on.
   */
  const generateCourse = useCallback((): void => {
    if (!opening || generatingCourse || game.status.phase === 'playing' || !review) return;
    setGeneratingCourse(true);
    void run(async () => {
      const created = await api.createCourse(
        courseFromGame({
          game,
          opening,
          bookPlies,
          side: mySeat,
          authorName: account?.name ?? getPlayerName(),
          review
        })
      );
      saveCourseToken(created.course.id, created.token);
      mergeCourse(created.course);
      navigate(`/course/${created.course.id}`);
    }).finally(() => {
      setGeneratingCourse(false);
    });
  }, [account?.name, bookPlies, game, generatingCourse, mySeat, opening, review, run]);

  const handleAcceptDraw = useCallback((): void => {
    draw('accept');
  }, [draw]);
  const handleDeclineDraw = useCallback((): void => {
    draw('decline');
  }, [draw]);
  const handleOfferDraw = useCallback((): void => {
    draw('offer');
  }, [draw]);

  const canRespondToDraw = Boolean(
    game.drawOffer && (hotseat || (mySeat !== null && game.drawOffer !== mySeat))
  );
  const myPendingOffer = Boolean(game.drawOffer && mySeat !== null && game.drawOffer === mySeat);
  const result = resultLabel(game);
  const openSeatCount =
    (game.seats.white.kind === 'open' ? 1 : 0) + (game.seats.black.kind === 'open' ? 1 : 0);
  // Before the first measurement the board simply fills the column; afterwards
  // the player bars and board share one exact square so they line up. The eval
  // bar is reserved in review mode, and the whole group spans the extra width.
  const evalVisible = evalCp !== null;
  const boardFrameStyle = boardSize > 0 ? { width: boardSize } : undefined;
  const groupStyle =
    boardSize > 0
      ? { width: boardSize + (evalVisible ? EVAL_BAR_WIDTH + EVAL_BAR_GAP : 0) }
      : undefined;
  const hasAgent = game.seats.white.kind === 'llm' || game.seats.black.kind === 'llm';
  const botGame = game.seats.white.kind === 'bot' && game.seats.black.kind === 'bot';
  const courseButtonHint =
    game.status.phase === 'playing'
      ? 'Finish the game and analyse it to generate a course'
      : review
        ? "Generate a course from this game's analysis"
        : 'Analyse the game to generate a course';
  const canGenerateCourse = game.status.phase !== 'playing' && review !== null;
  const sidePanelTabs: readonly PanelTab<SidePanelTab>[] = [
    { id: 'moves', label: 'Moves' },
    ...(game.status.phase === 'playing'
      ? []
      : [{ id: 'review' as const, label: 'Review', badge: review ? '✓' : undefined }]),
    { id: 'info', label: 'Info', badge: openSeatCount > 0 ? openSeatCount : undefined }
  ];

  return (
    <div className="mx-auto flex h-full w-full max-w-480 flex-col px-3 pb-3 pt-2 sm:px-6 lg:pb-4">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <span className="chip">Game {game.id}</span>
        {game.clock && <span className="chip">{describeTimeControl(game.clock)}</span>}
        {hotseat && <span className="chip chip-open">Hotseat</span>}
        {isSpectator && <span className="chip">Spectator</span>}
        {botGame && <span className="chip">Bot vs bot</span>}
        {hasAgent && <span className="chip chip-llm">LLM game</span>}
        {selectedPly !== null && (
          <button
            type="button"
            className="chip chip-llm"
            onClick={() => {
              selectPly(null);
            }}
            title="Exit review navigation"
          >
            Reviewing · exit
          </button>
        )}
        {previewing && <span className="chip chip-llm">Preview line</span>}
        <div className="ml-auto flex items-center gap-1">
          {canSwapColors && (
            <button
              type="button"
              className="btn btn-ghost px-2 py-1 text-xs"
              onClick={swapColors}
              disabled={busy}
              title="Swap seats before the first move"
            >
              <SwapIcon className="h-3.5 w-3.5" />
              Swap
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost px-2 py-1 text-xs"
            onClick={flip}
            title="Flip board"
          >
            <FlipIcon className="h-3.5 w-3.5" />
            Flip
          </button>
        </div>
      </div>

      <ErrorBanner message={error} className="mt-2 shrink-0 px-3 py-1.5 text-xs" />

      <div className="mt-2 grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <section className="flex min-h-0 min-w-0 flex-col">
          <div
            ref={boardSlotRef}
            className="flex min-h-0 w-full flex-1 items-center justify-center"
          >
            <div className="flex flex-col items-center" style={groupStyle}>
              <div ref={topCardRef} className="w-full pb-1.5">
                <PlayerCard
                  color={topColor}
                  game={game}
                  profile={profileFor(topColor)}
                  captured={material[topColor].captured}
                  advantage={topColor === 'white' ? material.advantage : -material.advantage}
                  clockMs={displayClockMs(topColor)}
                  clockCategory={clock?.category ?? null}
                  clockActive={clockRunning && !isReviewing && turnColor === topColor}
                  isActive={!isReviewing && turnColor === topColor}
                  isYou={mySeat === topColor}
                />
              </div>
              <div
                className="flex w-full items-center justify-center"
                style={{ gap: EVAL_BAR_GAP }}
              >
                {evalCp !== null && boardSize > 0 && (
                  <EvalBar cp={evalCp} orientation={orientation} height={boardSize} />
                )}
                {/* Never let flexbox squeeze the board: its width is the fitted size. */}
                <div className="w-full shrink-0" style={boardFrameStyle}>
                  <Board
                    game={game}
                    orientation={orientation}
                    canMove={canMove && !busy}
                    onMove={makeMove}
                    bestMove={previewing ? null : bestArrow}
                    bookMove={previewing ? null : bookArrow}
                    moveQuality={previewing ? null : displayedQuality}
                    previewMode={previewing}
                    {...(isReviewing ? { position: displayFen, lastMove: displayLastMove } : {})}
                  />
                </div>
              </div>
              <div ref={bottomCardRef} className="w-full pt-1.5">
                <PlayerCard
                  color={bottomColor}
                  game={game}
                  profile={profileFor(bottomColor)}
                  captured={material[bottomColor].captured}
                  advantage={bottomColor === 'white' ? material.advantage : -material.advantage}
                  clockMs={displayClockMs(bottomColor)}
                  clockCategory={clock?.category ?? null}
                  clockActive={clockRunning && !isReviewing && turnColor === bottomColor}
                  isActive={!isReviewing && turnColor === bottomColor}
                  isYou={mySeat === bottomColor}
                />
              </div>
            </div>
          </div>
        </section>

        <aside className="flex min-h-0 flex-col gap-2.5">
          <div className="panel flex flex-col overflow-hidden lg:min-h-0 lg:flex-1">
            <PanelTabs
              tabs={sidePanelTabs}
              active={tab}
              onSelect={setTab}
              right={`${game.moves.length} plies`}
            />

            <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold">{describeStatus(game)}</p>
                <p className="truncate text-[11px] text-muted">
                  {statusHint(game, hotseat, canMove, result, isSpectator)}
                </p>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                {game.status.phase === 'playing' && game.inCheck && (
                  <span className="chip chip-open">Check</span>
                )}
                {result && <span className="chip chip-llm">{result}</span>}
              </div>
            </div>

            {game.drawOffer && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2">
                <p className="min-w-0 flex-1 text-[11px] leading-4 text-amber-100/90">
                  {myPendingOffer
                    ? 'Draw offer sent. Waiting for the opponent.'
                    : `Draw offered by ${game.drawOffer}.`}
                </p>
                {canRespondToDraw && (
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      className="btn btn-primary px-2.5 py-1 text-[11px]"
                      disabled={busy}
                      onClick={handleAcceptDraw}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary px-2.5 py-1 text-[11px]"
                      disabled={busy}
                      onClick={handleDeclineDraw}
                    >
                      Decline
                    </button>
                  </div>
                )}
              </div>
            )}

            {tab === 'moves' ? (
              <div className="flex min-h-0 flex-col lg:flex-1">
                {opening && (
                  <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
                    <p className="min-w-0 flex-1 truncate text-[11px] leading-4 text-muted">
                      <OpeningLabel opening={opening} fen={openingFen} />
                    </p>
                    <button
                      type="button"
                      className="btn btn-ghost shrink-0 gap-1 px-1.5 py-1"
                      onClick={generateCourse}
                      disabled={generatingCourse || !canGenerateCourse}
                      aria-busy={generatingCourse}
                      aria-label="Generate a course from this game"
                      title={courseButtonHint}
                    >
                      <PlusIcon className="h-3.5 w-3.5" />
                      <GraduationCapIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                <MoveList
                  game={game}
                  qualities={qualities}
                  selectedPly={selectedPly}
                  onSelectPly={game.status.phase === 'playing' ? undefined : selectPly}
                />
                {selectedMiss ? (
                  <div className="shrink-0 border-t border-line px-2 py-1.5">
                    <MissPreview
                      game={game}
                      move={selectedMiss}
                      selectedStep={previewStep}
                      onSelectStep={selectPreviewStep}
                    />
                  </div>
                ) : null}
              </div>
            ) : tab === 'review' && game.status.phase !== 'playing' ? (
              <ReviewPanel
                game={game}
                state={reviewState}
                engine={engine}
                busy={reviewBusy}
                selectedPly={selectedPly}
                selectedPreviewStep={previewStep}
                onSelectPreviewStep={selectPreviewStep}
                onStart={analyzeGame}
                onRetryInstall={retryEngine}
                onSelectPly={selectPly}
              />
            ) : (
              <div className="scroll-thin min-h-0 space-y-3 overflow-y-auto p-3 text-xs leading-5 text-muted lg:flex-1">
                <section>
                  <h2 className="text-[11px] font-bold uppercase tracking-wider">Game info</h2>
                  <dl className="mt-2 space-y-1.5">
                    <DetailRow label="Game" value={game.id} mono />
                    <DetailRow label="White" value={seatLabel(game.seats.white)} />
                    <DetailRow label="Black" value={seatLabel(game.seats.black)} />
                    <DetailRow
                      label="Time control"
                      value={game.clock ? describeTimeControl(game.clock) : 'Untimed'}
                    />
                    {opening && (
                      <DetailRow label="Opening" value={`${opening.name} (${opening.eco})`} />
                    )}
                    <DetailRow label="Moves" value={`${game.moves.length} plies`} />
                  </dl>
                </section>

                {game.clock &&
                  game.clock.turnStartedAt === null &&
                  game.status.phase === 'playing' && (
                    <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
                      Clock starts once both seats are filled.
                    </p>
                  )}

                {game.status.phase !== 'playing' && game.lastMove?.note && (
                  <section className="rounded-lg border border-line bg-panel-2 px-3 py-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-ink">
                      Last move note
                    </p>
                    <p className="mt-1 leading-5">{game.lastMove.note}</p>
                  </section>
                )}

                {game.status.phase !== 'playing' && (
                  <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
                    This game is finished. Start a new one from the Games page to play again.
                  </p>
                )}

                {hasAgent && game.status.phase === 'playing' && (
                  <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
                    Agent reasoning is revealed in the PGN once the game ends.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-col gap-2">
            {openSeatCount > 0 && (
              <button
                type="button"
                className="btn btn-primary w-full py-2 text-xs"
                disabled={busy}
                onClick={() => {
                  setInviteOpen(true);
                }}
              >
                <PlusIcon className="h-4 w-4" />
                Invite a player
              </button>
            )}

            {game.status.phase === 'playing' ? (
              <div className="flex gap-2">
                {(mySeat !== null || hotseat) && (
                  <button
                    type="button"
                    className="btn btn-secondary flex-1 py-1.5 text-xs"
                    disabled={busy || Boolean(game.drawOffer)}
                    onClick={handleOfferDraw}
                  >
                    <HandshakeIcon className="h-4 w-4" />
                    {hotseat ? `Offer draw (${game.turn})` : 'Offer draw'}
                  </button>
                )}
                {mySeat && (
                  <button
                    type="button"
                    className="btn btn-danger flex-1 py-1.5 text-xs"
                    disabled={busy}
                    onClick={resign}
                  >
                    <FlagIcon className="h-4 w-4" />
                    Resign
                  </button>
                )}
              </div>
            ) : (
              <MoveControls
                total={game.moves.length}
                mode={boardMode}
                onSelectPly={selectPly}
                onPreviewStep={setPreviewStep}
              />
            )}

            <div className="flex gap-2">
              <CopyButton
                copied={copied}
                onClick={handleCopyPgn}
                disabled={!game.pgn}
                className="btn btn-secondary flex-1 py-1.5 text-xs"
                copiedLabel="PGN copied"
              >
                Copy PGN
              </CopyButton>
              <DeleteButton label="game" onClick={deleteGame} />
            </div>
          </div>
        </aside>
      </div>

      <Dialog
        open={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
        }}
        title={`Invite to game ${game.id}`}
        widthClass="max-w-lg"
      >
        <InvitePanel
          embedded
          game={game}
          joining={busy}
          onJoin={(seat) => {
            setInviteOpen(false);
            join(seat);
          }}
        />
      </Dialog>
    </div>
  );
}
