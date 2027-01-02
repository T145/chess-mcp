import type { ReactNode } from 'react';

import { AnalysisIcon, BoardIcon, BookIcon, FlipIcon, SearchIcon } from '../Icons';

export type AnalysisTabId = 'analysis' | 'games' | 'explore' | 'library';

interface TabDefinition {
  readonly id: AnalysisTabId;
  readonly label: string;
  readonly icon: ReactNode;
}

const TABS: readonly TabDefinition[] = [
  { id: 'analysis', label: 'Analysis', icon: <AnalysisIcon className="h-4 w-4" /> },
  { id: 'games', label: 'Games', icon: <BoardIcon className="h-4 w-4" /> },
  { id: 'explore', label: 'Explore', icon: <SearchIcon className="h-4 w-4" /> },
  { id: 'library', label: 'Library', icon: <BookIcon className="h-4 w-4" /> }
];

interface AnalysisPanelHeaderProps {
  readonly tab: AnalysisTabId;
  readonly onSelectTab: (tab: AnalysisTabId) => void;
  readonly onFlip: () => void;
}

/** The panel title, the flip control, and the Analysis / Games / Explore tabs. */
export function AnalysisPanelHeader({
  tab,
  onSelectTab,
  onFlip
}: Readonly<AnalysisPanelHeaderProps>) {
  return (
    <div className="shrink-0 border-b border-line">
      <div className="relative flex items-center justify-center gap-2 px-3 py-2.5">
        <AnalysisIcon className="h-4 w-4 text-accent-strong" />
        <h1 className="text-sm font-semibold tracking-tight">Analysis</h1>
        <button
          type="button"
          className="absolute right-2 rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-ink"
          onClick={onFlip}
          aria-label="Flip board"
          title="Flip board"
        >
          <FlipIcon className="h-4 w-4" />
        </button>
      </div>
      <div className="flex items-stretch border-t border-line">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={entry.id === tab}
            className={`relative flex flex-1 flex-col items-center gap-1 px-2 py-2 text-[11px] font-semibold transition-colors ${
              entry.id === tab
                ? 'text-ink after:absolute after:inset-x-4 after:bottom-0 after:h-0.5 after:bg-accent'
                : 'text-muted hover:text-ink'
            }`}
            onClick={() => {
              onSelectTab(entry.id);
            }}
          >
            {entry.icon}
            {entry.label}
          </button>
        ))}
      </div>
    </div>
  );
}
