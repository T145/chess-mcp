import type { BoardThemeEntry } from '../lib/boardThemes';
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

interface BoardThemePickerProps {
  readonly themes: readonly BoardThemeEntry[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
}

/** The square styles: one swatch per board. */
export function BoardThemePicker({ themes, selectedId, onSelect }: BoardThemePickerProps) {
  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="sr-only">Board</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
        {themes.map((theme) => {
          const active = theme.id === selectedId;
          return (
            <button
              key={theme.id}
              type="button"
              aria-pressed={active}
              title={theme.name}
              onClick={() => {
                onSelect(theme.id);
              }}
              className={`relative rounded-xl border p-2 transition-colors ${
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
  );
}
