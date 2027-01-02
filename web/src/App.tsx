import { Suspense, useEffect, useState } from 'react';

import { Games } from './components/Games';
import { MenuIcon } from './components/Icons';
import { Sidebar } from './components/Sidebar';
import { ViewSkeleton } from './components/ViewState';
import { api } from './lib/api';
import { clearAccount, getAccount, saveAccount, type StoredAccount } from './lib/account';
import { refreshCourses, startLive, useLive } from './lib/live';
import { lazyPage } from './lib/lazyPage';
import { setBoardBackgroundInGame, syncBoardWithAccount } from './lib/boardThemes';
import { syncPieceThemeWithAccount } from './lib/pieceThemes';
import { Link, usePathname } from './lib/router';

/**
 * The lobby is the landing page, so it ships with the shell. The other pages
 * carry the board, the engine review or the course player and load on first
 * visit instead.
 */
const GameView = lazyPage(() =>
  import('./components/GameView').then((module) => ({ default: module.GameView }))
);
const CourseView = lazyPage(() =>
  import('./components/CourseView').then((module) => ({ default: module.CourseView }))
);
const Classroom = lazyPage(() =>
  import('./components/Classroom').then((module) => ({ default: module.Classroom }))
);
const ThemesPage = lazyPage(() =>
  import('./components/ThemesPage').then((module) => ({ default: module.ThemesPage }))
);
const PuzzlesPage = lazyPage(() =>
  import('./components/PuzzlesPage').then((module) => ({ default: module.PuzzlesPage }))
);
const DailyPuzzlePage = lazyPage(() =>
  import('./components/DailyPuzzlePage').then((module) => ({ default: module.DailyPuzzlePage }))
);
const AnalysisPage = lazyPage(() =>
  import('./components/AnalysisPage').then((module) => ({ default: module.AnalysisPage }))
);
const LearnPage = lazyPage(() =>
  import('./components/LearnPage').then((module) => ({ default: module.LearnPage }))
);
const OverviewPage = lazyPage(() =>
  import('./components/OverviewPage').then((module) => ({ default: module.OverviewPage }))
);
const TrainingPage = lazyPage(() =>
  import('./components/TrainingPage').then((module) => ({ default: module.TrainingPage }))
);
const NewGameDialog = lazyPage(() =>
  import('./components/NewGameDialog').then((module) => ({ default: module.NewGameDialog }))
);
const NewCourseDialog = lazyPage(() =>
  import('./components/NewCourseDialog').then((module) => ({ default: module.NewCourseDialog }))
);
const AccountDialog = lazyPage(() =>
  import('./components/AccountDialog').then((module) => ({ default: module.AccountDialog }))
);

const COLLAPSE_KEY = 'chess-mcp:sidebar-collapsed';

export function App() {
  const pathname = usePathname();
  const { connected } = useLive();
  const [newGameOpen, setNewGameOpen] = useState(false);
  const [newCourseOpen, setNewCourseOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [account, setAccount] = useState<StoredAccount | null>(() => getAccount());
  const [signingOut, setSigningOut] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    startLive();
  }, []);

  // Refresh the signed-in account from the HttpOnly session cookie on startup.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { profile } = await api.getSession();
        if (!active) return;
        if (profile) {
          setAccount(saveAccount(profile));
          // Restore the board and piece set this account last chose.
          void syncPieceThemeWithAccount();
          void syncBoardWithAccount();
        } else {
          clearAccount();
          setAccount(null);
        }
        // Course progress follows the account, so reload it for this identity.
        refreshCourses();
      } catch {
        // Keep the cached account when the server is briefly unavailable.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const gameMatch = /^\/game\/([a-f0-9]{8})$/iu.exec(pathname);
  const gameId = gameMatch?.[1] ?? null;
  const courseMatch = /^\/course\/([a-f0-9]{8})$/iu.exec(pathname);
  const courseId = courseMatch?.[1] ?? null;
  // Puzzles and courses fill the screen at every width: their own panels scroll
  // inside, so swiping anywhere on the page can never move the page itself. A
  // game page pins to the viewport from `lg` up, and scrolls on a phone.
  const classroom = pathname === '/classroom';
  const learnPage = pathname === '/learn';
  const overviewPage = pathname === '/overview';
  const trainingPage = pathname === '/training';
  const themesPage = pathname === '/themes';
  const puzzlesPage = pathname === '/puzzles';
  const dailyPuzzlePage = pathname === '/puzzles/daily';
  const analysisPage = pathname === '/analysis';
  const fixedPage = puzzlesPage || dailyPuzzlePage || analysisPage || courseId !== null;
  const inGame = gameId !== null || courseId !== null || analysisPage;

  useEffect(() => {
    setBoardBackgroundInGame(inGame);
  }, [inGame]);

  const toggleCollapsed = (): void => {
    setCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // The in-memory state still works for this tab.
      }
      return next;
    });
  };

  /**
   * Sign out straight from the sidebar. If the request fails, the account
   * dialog opens so the error can be shown next to the retry button.
   */
  const signOut = async (): Promise<void> => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api.signout();
      clearAccount();
      setAccount(null);
      refreshCourses();
    } catch {
      setAccountOpen(true);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div
      className={`flex ${
        fixedPage
          ? 'h-dvh min-h-0 overflow-hidden'
          : `min-h-screen ${gameId ? 'lg:h-dvh lg:min-h-0 lg:overflow-hidden' : ''}`
      }`}
    >
      <Sidebar
        pathname={pathname}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        connected={connected}
        account={account}
        accountBusy={signingOut}
        onToggleCollapsed={toggleCollapsed}
        onCloseMobile={() => {
          setMobileOpen(false);
        }}
        onNewGame={() => {
          setNewGameOpen(true);
        }}
        onNewCourse={() => {
          setNewCourseOpen(true);
        }}
        onAccount={() => {
          setAccountOpen(true);
        }}
        onSignOut={() => {
          void signOut();
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-line/80 bg-surface/90 px-4 backdrop-blur-md lg:hidden">
          <button
            type="button"
            className="rounded-lg p-1.5 text-muted hover:bg-white/10 hover:text-ink"
            onClick={() => {
              setMobileOpen(true);
            }}
            aria-label="Open menu"
          >
            <MenuIcon className="h-5 w-5" />
          </button>
          <Link to="/" className="flex min-w-0 items-center gap-2">
            <span className="text-sm font-semibold tracking-tight">Chess MCP</span>
          </Link>
        </div>

        <main
          className={
            fixedPage
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : gameId
                ? 'flex-1 lg:flex lg:min-h-0 lg:flex-col lg:overflow-hidden'
                : 'flex-1'
          }
        >
          <Suspense fallback={<ViewSkeleton />}>
            {gameId ? (
              <GameView
                key={gameId.toLowerCase()}
                gameId={gameId.toLowerCase()}
                account={account}
              />
            ) : courseId ? (
              <CourseView
                key={courseId.toLowerCase()}
                courseId={courseId.toLowerCase()}
                account={account}
              />
            ) : classroom ? (
              <Classroom
                onNewCourse={() => {
                  setNewCourseOpen(true);
                }}
              />
            ) : learnPage ? (
              <LearnPage />
            ) : overviewPage ? (
              <OverviewPage
                account={account}
                onOpenAccount={() => {
                  setAccountOpen(true);
                }}
              />
            ) : trainingPage ? (
              <TrainingPage
                account={account}
                onOpenAccount={() => {
                  setAccountOpen(true);
                }}
              />
            ) : themesPage ? (
              <ThemesPage />
            ) : dailyPuzzlePage ? (
              <DailyPuzzlePage />
            ) : puzzlesPage ? (
              <PuzzlesPage account={account} />
            ) : analysisPage ? (
              <AnalysisPage />
            ) : (
              <Games
                account={account}
                onNewGame={() => {
                  setNewGameOpen(true);
                }}
                onOpenAccount={() => {
                  setAccountOpen(true);
                }}
              />
            )}
          </Suspense>
        </main>

        {!gameId && !courseId && !puzzlesPage && !dailyPuzzlePage && !analysisPage && (
          <footer className="border-t border-line/70 py-4">
            <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 text-[11px] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <span>
                MCP: <code className="text-ink/80">{window.location.origin}/mcp</code> (games) ·{' '}
                <code className="text-ink/80">{window.location.origin}/mcp/courses</code> (courses)
              </span>
              <span>Local only · games and courses live on this machine</span>
            </div>
          </footer>
        )}
      </div>

      <Suspense fallback={null}>
        {newGameOpen && (
          <NewGameDialog
            open
            account={account}
            onClose={() => {
              setNewGameOpen(false);
            }}
          />
        )}
        {newCourseOpen && (
          <NewCourseDialog
            open
            onClose={() => {
              setNewCourseOpen(false);
            }}
          />
        )}
        {accountOpen && (
          <AccountDialog
            open
            account={account}
            onChange={(next) => {
              setAccount(next);
              // A fresh sign-in should pick up that account's saved appearance
              // and its course progress.
              if (next) {
                void syncPieceThemeWithAccount();
                void syncBoardWithAccount();
              }
              refreshCourses();
            }}
            onClose={() => {
              setAccountOpen(false);
            }}
          />
        )}
      </Suspense>
    </div>
  );
}
