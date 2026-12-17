import { useEffect, useState } from 'react';

import { Classroom } from './components/Classroom';
import { CourseView } from './components/CourseView';
import { GameView } from './components/GameView';
import { MenuIcon } from './components/Icons';
import { Games } from './components/Games';
import { NewCourseDialog } from './components/NewCourseDialog';
import { NewGameDialog } from './components/NewGameDialog';
import { AccountDialog } from './components/AccountDialog';
import { PuzzlesPage } from './components/PuzzlesPage';
import { Sidebar } from './components/Sidebar';
import { ThemesPage } from './components/ThemesPage';
import { api } from './lib/api';
import { clearAccount, getAccount, saveAccount, type StoredAccount } from './lib/account';
import { refreshCourses, startLive, useLive } from './lib/live';
import { syncBoardWithAccount } from './lib/boardThemes';
import { syncPieceThemeWithAccount } from './lib/pieceThemes';
import { Link, usePathname } from './lib/router';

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
  const classroom = pathname === '/classroom';
  const themesPage = pathname === '/themes';
  const puzzlesPage = pathname === '/puzzles';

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
        puzzlesPage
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
            puzzlesPage
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : gameId
                ? 'flex-1 lg:flex lg:min-h-0 lg:flex-col lg:overflow-hidden'
                : 'flex-1'
          }
        >
          {gameId ? (
            <GameView key={gameId.toLowerCase()} gameId={gameId.toLowerCase()} account={account} />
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
          ) : themesPage ? (
            <ThemesPage />
          ) : puzzlesPage ? (
            <PuzzlesPage account={account} />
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
        </main>

        {!gameId && !courseId && !puzzlesPage && (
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
    </div>
  );
}
