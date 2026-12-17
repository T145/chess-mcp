import { useEffect } from 'react';

import {
  loadBoardCatalog,
  setBoardBackground,
  setBoardTheme,
  useBoardBackground,
  useBoardCatalog,
  useBoardTheme,
  syncBoardWithAccount
} from '../lib/boardThemes';
import { CheckIcon } from './Icons';

function BoardSwatch({
  light,
  dark,
  textureUrl
}: Readonly<{ light: string; dark: string; textureUrl: string | null }>) {
  return (
    <div
      className="grid aspect-square grid-cols-2 grid-rows-2 overflow-hidden rounded-md border border-line bg-cover bg-center"
      style={
        textureUrl ? { backgroundImage: `url(${textureUrl})`, backgroundSize: 'cover' } : undefined
      }
    >
      <span style={{ backgroundColor: light, opacity: textureUrl ? 0 : 1 }} />
      <span style={{ backgroundColor: dark, opacity: textureUrl ? 0 : 1 }} />
      <span style={{ backgroundColor: dark, opacity: textureUrl ? 0 : 1 }} />
      <span style={{ backgroundColor: light, opacity: textureUrl ? 0 : 1 }} />
    </div>
  );
}

/** Board squares and the backdrop drawn behind the board. */
export function BoardPicker() {
  const board = useBoardTheme();
  const background = useBoardBackground();
  const { themes, backgrounds } = useBoardCatalog();

  useEffect(() => {
    void loadBoardCatalog();
    void syncBoardWithAccount();
    const timer = window.setInterval(() => void loadBoardCatalog(), 2_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="space-y-6">
      <fieldset className="min-w-0 border-0 p-0">
        <legend className="mb-2 text-sm font-semibold">Board</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {themes.map((theme) => {
            const active = theme.id === board.id;
            return (
              <button
                key={theme.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setBoardTheme(theme.id);
                }}
                className={`rounded-xl border p-2 text-left transition-colors ${
                  active
                    ? 'border-accent bg-accent/10'
                    : 'border-line bg-panel-2 hover:border-muted/40'
                }`}
              >
                <BoardSwatch light={theme.light} dark={theme.dark} textureUrl={theme.textureUrl} />
                <span className="mt-2 flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold">{theme.name}</span>
                  {active && <CheckIcon className="ml-auto h-4 w-4 shrink-0 text-accent-strong" />}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="min-w-0 border-0 p-0">
        <legend className="mb-2 text-sm font-semibold">Background</legend>
        <p className="mb-2 text-xs text-muted">
          Artwork from Chess.com&apos;s monthly bot drops, drawn behind the board.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          <button
            type="button"
            aria-pressed={background === null}
            onClick={() => {
              setBoardBackground(null);
            }}
            className={`rounded-xl border p-2 text-left transition-colors ${
              background === null
                ? 'border-accent bg-accent/10'
                : 'border-line bg-panel-2 hover:border-muted/40'
            }`}
          >
            <div className="grid aspect-square place-items-center rounded-md border border-line bg-surface text-xs text-muted">
              None
            </div>
            <span className="mt-2 flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold">None</span>
              {background === null && (
                <CheckIcon className="ml-auto h-4 w-4 shrink-0 text-accent-strong" />
              )}
            </span>
          </button>
          {backgrounds.map((entry) => {
            const active = entry.id === background?.id;
            return (
              <button
                key={entry.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setBoardBackground(entry.id);
                }}
                className={`rounded-xl border p-2 text-left transition-colors ${
                  active
                    ? 'border-accent bg-accent/10'
                    : 'border-line bg-panel-2 hover:border-muted/40'
                }`}
              >
                <img
                  src={entry.url}
                  alt=""
                  loading="lazy"
                  className="aspect-square w-full rounded-md border border-line object-cover"
                />
                <span className="mt-2 flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold">{entry.name}</span>
                  {active && <CheckIcon className="ml-auto h-4 w-4 shrink-0 text-accent-strong" />}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
