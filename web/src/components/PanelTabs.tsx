import type { ReactNode } from 'react';

export interface PanelTab<Id extends string> {
  readonly id: Id;
  readonly label: string;
  /** A count or glyph shown in a pill after the label; omit for none. */
  readonly badge?: ReactNode;
}

interface PanelTabsProps<Id extends string> {
  readonly tabs: readonly PanelTab<Id>[];
  readonly active: Id;
  readonly onSelect: (id: Id) => void;
  /** Match the panel's text size: `sm` for course lessons, `xs` for games. */
  readonly size?: 'sm' | 'xs';
  /** Muted text pinned to the right of the bar, such as a move count. */
  readonly right?: ReactNode;
}

/**
 * The tab strip that heads a side panel. The active tab is underlined with the
 * accent colour and carries `aria-pressed`, so it doubles as a toggle group.
 */
export function PanelTabs<Id extends string>({
  tabs,
  active,
  onSelect,
  size = 'xs',
  right
}: Readonly<PanelTabsProps<Id>>) {
  const textSize = size === 'sm' ? 'text-sm' : 'text-xs';

  return (
    <div className="flex shrink-0 items-stretch border-b border-line">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-pressed={tab.id === active}
          className={`relative shrink-0 px-4 py-2.5 font-semibold transition-colors ${textSize} ${
            tab.id === active
              ? 'text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-accent'
              : 'text-muted hover:text-ink'
          }`}
          onClick={() => {
            onSelect(tab.id);
          }}
        >
          {tab.label}
          {tab.badge !== undefined && tab.badge !== null && (
            <span className="ml-1.5 rounded-full bg-accent/20 px-1.5 text-[10px] font-bold text-accent-strong">
              {tab.badge}
            </span>
          )}
        </button>
      ))}
      {right !== undefined && (
        <span className="ml-auto self-center pr-3 text-[11px] text-muted">{right}</span>
      )}
    </div>
  );
}
