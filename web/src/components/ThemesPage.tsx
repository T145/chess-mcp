import { useEffect, useState } from 'react';

import {
  loadBoardCatalog,
  setBoardBackground,
  setBoardTheme,
  syncBoardWithAccount,
  useBoardBackground,
  useBoardCatalog,
  useBoardTheme
} from '../lib/boardThemes';
import {
  loadPieceThemeCatalog,
  setPieceTheme,
  usePieceTheme,
  usePieceThemes
} from '../lib/pieceThemes';
import { BoardBackgroundPicker } from './BoardBackgroundPicker';
import { BoardThemePicker } from './BoardThemePicker';
import { CheckIcon } from './Icons';
import { PieceThemePicker } from './PieceThemePicker';
import { ThemeOverview, type ThemeOverviewData } from './ThemeOverview';
import { ThemePreview } from './ThemePreview';

const TABS = [
  { id: 'boards', label: 'Boards' },
  { id: 'pieces', label: 'Pieces' },
  { id: 'background', label: 'Background' },
  { id: 'presets', label: 'Presets' }
] as const;

type TabId = (typeof TABS)[number]['id'];

/** Board, pieces and backdrop combinations worth a single click. */
const PRESETS: readonly {
  readonly id: string;
  readonly name: string;
  readonly boardId: string;
  readonly pieceId: string;
  readonly backgroundId: string | null;
}[] = [
  {
    id: 'classic',
    name: 'Classic',
    boardId: 'board-brown',
    pieceId: 'lichess-cburnett',
    backgroundId: null
  },
  {
    id: 'tournament',
    name: 'Tournament',
    boardId: 'board-default',
    pieceId: 'chessnut',
    backgroundId: null
  },
  {
    id: 'midnight',
    name: 'Midnight',
    boardId: 'board-blue',
    pieceId: 'chesscom-neo',
    backgroundId: null
  },
  {
    id: 'alpha',
    name: 'Alpha',
    boardId: 'board-default',
    pieceId: 'lichess-alpha',
    backgroundId: null
  }
];

/** Board, pieces and backdrop in one place; every pick applies to the app at once. */
export function ThemesPage() {
  const themes = usePieceThemes();
  const pieceTheme = usePieceTheme();
  const boardTheme = useBoardTheme();
  const background = useBoardBackground();
  const { themes: boards, backgrounds } = useBoardCatalog();

  const [tab, setTab] = useState<TabId>('pieces');
  const [hoveredPieceId, setHoveredPieceId] = useState<string | null>(null);
  const backgroundId = background?.id ?? null;

  useEffect(() => {
    void loadPieceThemeCatalog();
    void loadBoardCatalog();
    void syncBoardWithAccount();
    const timer = window.setInterval(() => {
      void loadPieceThemeCatalog();
      void loadBoardCatalog();
    }, 2_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const previewPieces =
    themes.find((theme) => theme.id === (hoveredPieceId ?? pieceTheme.id)) ?? pieceTheme;
  const previewBase =
    previewPieces.variantOf === undefined
      ? undefined
      : themes.find((theme) => theme.id === previewPieces.variantOf)?.name;
  // The overview credits whatever the open tab is choosing: the board, the
  // backdrop, or — for the piece tabs — the set the preview is drawing.
  const overview: { readonly theme: ThemeOverviewData | null; readonly basedOn?: string } =
    tab === 'boards'
      ? { theme: boardTheme }
      : tab === 'background'
        ? { theme: background }
        : { theme: previewPieces, basedOn: previewBase };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-14 sm:px-6">
      <section className="py-10 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Board &amp; Pieces</h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          Customize the look and feel of your chess set.
        </p>
      </section>

      <div
        role="tablist"
        aria-label="Customization"
        className="mb-6 flex gap-6 border-b border-line"
      >
        {TABS.map((entry) => {
          const active = entry.id === tab;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(entry.id);
              }}
              className={`-mb-px border-b-2 pb-2 text-sm font-semibold transition-colors ${
                active ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {entry.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          {tab === 'boards' && (
            <BoardThemePicker themes={boards} selectedId={boardTheme.id} onSelect={setBoardTheme} />
          )}

          {tab === 'pieces' && (
            <PieceThemePicker
              themes={themes}
              selectedId={pieceTheme.id}
              onSelect={setPieceTheme}
              onHover={setHoveredPieceId}
            />
          )}

          {tab === 'background' && (
            <BoardBackgroundPicker
              backgrounds={backgrounds}
              selectedId={backgroundId}
              onSelect={setBoardBackground}
            />
          )}

          {tab === 'presets' && (
            <div className="grid gap-2 sm:grid-cols-2">
              {PRESETS.map((preset) => {
                const active =
                  preset.boardId === boardTheme.id &&
                  preset.pieceId === pieceTheme.id &&
                  preset.backgroundId === backgroundId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setBoardTheme(preset.boardId);
                      setPieceTheme(preset.pieceId);
                      setBoardBackground(preset.backgroundId);
                    }}
                    className={`flex items-center gap-2 rounded-xl border p-3 text-left text-sm font-semibold transition-colors ${
                      active
                        ? 'border-accent bg-accent/10'
                        : 'border-line bg-panel-2 hover:border-muted/40'
                    }`}
                  >
                    {preset.name}
                    {active && <CheckIcon className="ml-auto h-4 w-4 text-accent-strong" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="self-start lg:sticky lg:top-6">
          <ThemePreview board={boardTheme} pieces={previewPieces} />
          <ThemeOverview theme={overview.theme} basedOn={overview.basedOn} />
        </div>
      </div>
    </div>
  );
}
