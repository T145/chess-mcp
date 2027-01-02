import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { StoredAccount } from '../lib/account';
import { BRAND_MARK } from '../lib/brand';
import { Link } from '../lib/router';
import {
  AnalysisIcon,
  BookIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  GraduationCapIcon,
  HomeIcon,
  LearnIcon,
  PaletteIcon,
  PlusIcon,
  PuzzleIcon,
  TargetIcon,
  UserIcon,
  WifiIcon,
  WifiOffIcon
} from './Icons';
import { ProfileCard } from './ProfileCard';

interface SidebarLinkProps {
  readonly to: string;
  readonly label: string;
  readonly active: boolean;
  readonly compact: boolean;
  readonly children: ReactNode;
  readonly onClick: () => void;
}

function SidebarLink({ to, label, active, compact, children, onClick }: SidebarLinkProps) {
  return (
    <Link
      to={to}
      onClick={onClick}
      title={compact ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
        active ? 'bg-accent/15 text-ink' : 'text-muted hover:bg-white/5 hover:text-ink'
      } ${compact ? 'justify-center' : ''}`}
    >
      <span className="shrink-0">{children}</span>
      {!compact && <span>{label}</span>}
    </Link>
  );
}

interface SidebarProps {
  pathname: string;
  collapsed: boolean;
  mobileOpen: boolean;
  connected: boolean;
  account: StoredAccount | null;
  accountBusy: boolean;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
  onNewGame: () => void;
  onNewCourse: () => void;
  onAccount: () => void;
  onSignOut: () => void;
}

/** Retractable primary navigation; a drawer on small screens. */
export function Sidebar({
  pathname,
  collapsed,
  mobileOpen,
  connected,
  account,
  accountBusy,
  onToggleCollapsed,
  onCloseMobile,
  onNewGame,
  onNewCourse,
  onAccount,
  onSignOut
}: Readonly<SidebarProps>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const compact = collapsed && !mobileOpen;

  useEffect(() => {
    if (!menuOpen) return () => {};
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  const closeAll = (): void => {
    setMenuOpen(false);
    onCloseMobile();
  };

  const startNew = (action: () => void): void => {
    setMenuOpen(false);
    onCloseMobile();
    action();
  };

  const gamesActive = pathname === '/' || pathname.startsWith('/game/');
  const analysisActive = pathname.startsWith('/analysis');
  const classroomActive = pathname.startsWith('/classroom') || pathname.startsWith('/course/');
  const learnActive = pathname.startsWith('/learn');
  const overviewActive = pathname.startsWith('/overview');
  const trainingActive = pathname.startsWith('/training');
  const themesActive = pathname === '/themes';
  const puzzlesActive = pathname.startsWith('/puzzles');
  const dailyPuzzleActive = pathname === '/puzzles/daily';
  const practiceActive = pathname === '/puzzles';

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
          aria-hidden
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-line/80 bg-surface/95 transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-dvh lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${compact ? 'lg:w-16' : 'lg:w-60'}`}
      >
        {compact ? (
          // A 4rem rail cannot fit the 2rem mark and the toggle side by side
          // (that overflow was the stray sliver under the online dot), so the
          // collapsed header stacks them.
          <div className="flex shrink-0 flex-col items-center gap-1 border-b border-line/80 px-2 py-2">
            <Link
              to="/"
              onClick={closeAll}
              className="relative flex items-center"
              title="Chess MCP"
            >
              <img
                src={BRAND_MARK.src}
                alt=""
                width={32}
                height={32}
                className="h-8 w-8 rounded-lg"
              />
              <span
                className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ${
                  connected ? 'bg-accent' : 'bg-amber-400'
                }`}
                title={connected ? 'Live connection' : 'Offline'}
              />
            </Link>
            <button
              type="button"
              className="rounded-lg p-1 text-muted hover:bg-white/10 hover:text-ink"
              onClick={onToggleCollapsed}
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line/80 px-3">
            <Link to="/" onClick={closeAll} className="relative flex min-w-0 items-center gap-2.5">
              <img
                src={BRAND_MARK.src}
                alt=""
                width={32}
                height={32}
                className="h-8 w-8 rounded-lg"
              />
              <span className="truncate text-sm font-semibold tracking-tight">Chess MCP</span>
            </Link>
            <span
              className="flex items-center text-[11px] text-muted"
              title={connected ? 'Live connection' : 'Offline'}
            >
              {connected ? (
                <WifiIcon className="h-3.5 w-3.5 text-accent" />
              ) : (
                <WifiOffIcon className="h-3.5 w-3.5 text-amber-400" />
              )}
            </span>
            <button
              type="button"
              className="ml-auto hidden rounded-lg p-1.5 text-muted hover:bg-white/10 hover:text-ink lg:inline-flex"
              onClick={onToggleCollapsed}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <ChevronRightIcon className="h-4 w-4 rotate-180" />
            </button>
            <button
              type="button"
              className="ml-auto rounded-lg p-1.5 text-muted hover:bg-white/10 hover:text-ink lg:hidden"
              onClick={onCloseMobile}
              aria-label="Close menu"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
        )}

        <ProfileCard
          account={account}
          compact={compact}
          busy={accountBusy}
          onOpen={() => {
            closeAll();
            onAccount();
          }}
          onSignOut={onSignOut}
        />

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          <SidebarLink
            to="/"
            label="Games"
            active={gamesActive}
            compact={compact}
            onClick={closeAll}
          >
            <HomeIcon className="h-4 w-4" />
          </SidebarLink>
          <SidebarLink
            to="/analysis"
            label="Analysis"
            active={analysisActive}
            compact={compact}
            onClick={closeAll}
          >
            <AnalysisIcon className="h-4 w-4" />
          </SidebarLink>
          <SidebarLink
            to="/classroom"
            label="Classroom"
            active={classroomActive}
            compact={compact}
            onClick={closeAll}
          >
            <GraduationCapIcon className="h-4 w-4" />
          </SidebarLink>
          <SidebarLink
            to="/learn"
            label="Learn"
            active={learnActive}
            compact={compact}
            onClick={closeAll}
          >
            <LearnIcon className="h-4 w-4" />
          </SidebarLink>
          <SidebarLink
            to="/overview"
            label="Player"
            active={overviewActive}
            compact={compact}
            onClick={closeAll}
          >
            <UserIcon className="h-4 w-4" />
          </SidebarLink>
          <SidebarLink
            to="/training"
            label="Training"
            active={trainingActive}
            compact={compact}
            onClick={closeAll}
          >
            <TargetIcon className="h-4 w-4" />
          </SidebarLink>
          <SidebarLink
            to="/themes"
            label="Customization"
            active={themesActive}
            compact={compact}
            onClick={closeAll}
          >
            <PaletteIcon className="h-4 w-4" />
          </SidebarLink>
          <SidebarLink
            to="/puzzles"
            label="Puzzles"
            active={puzzlesActive}
            compact={compact}
            onClick={closeAll}
          >
            <PuzzleIcon className="h-4 w-4" />
          </SidebarLink>
          {puzzlesActive && !compact && (
            <div
              className="ml-4 space-y-0.5 border-l border-line/70 pl-2"
              aria-label="Puzzle sections"
            >
              <Link
                to="/puzzles"
                onClick={closeAll}
                aria-current={practiceActive ? 'page' : undefined}
                className={`flex items-center rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                  practiceActive
                    ? 'bg-accent/15 text-ink'
                    : 'text-muted hover:bg-white/5 hover:text-ink'
                }`}
              >
                Practice
              </Link>
              <Link
                to="/puzzles/daily"
                onClick={closeAll}
                aria-current={dailyPuzzleActive ? 'page' : undefined}
                className={`flex items-center rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                  dailyPuzzleActive
                    ? 'bg-accent/15 text-ink'
                    : 'text-muted hover:bg-white/5 hover:text-ink'
                }`}
              >
                Daily Puzzle
              </Link>
            </div>
          )}
        </nav>

        <div className="shrink-0 space-y-2 border-t border-line/80 p-2">
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              className={`btn btn-primary w-full py-2 text-xs ${compact ? 'justify-center px-0' : ''}`}
              onClick={() => {
                setMenuOpen((open) => !open);
              }}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="New"
            >
              <PlusIcon className="h-4 w-4" />
              {!compact && <span>New</span>}
              {!compact && <ChevronDownIcon className="ml-auto h-3.5 w-3.5" />}
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute bottom-full left-0 z-50 mb-1 w-52 rounded-xl border border-line bg-panel p-1 shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink hover:bg-white/10"
                  onClick={() => {
                    startNew(onNewGame);
                  }}
                >
                  <PlusIcon className="h-4 w-4 text-muted" />
                  New game
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink hover:bg-white/10"
                  onClick={() => {
                    startNew(onNewCourse);
                  }}
                >
                  <BookIcon className="h-4 w-4 text-muted" />
                  New course
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
