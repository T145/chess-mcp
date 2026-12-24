import type { BoardBackgroundEntry } from '../lib/boardThemes';
import { sortThemesByName } from '../lib/themeOrder';
import { CheckIcon } from './Icons';

interface BoardBackgroundPickerProps {
  readonly backgrounds: readonly BoardBackgroundEntry[];
  readonly selectedId: string | null;
  readonly onSelect: (id: string | null) => void;
}

/** The backdrops drawn behind the board, plus the "None" option. */
export function BoardBackgroundPicker({
  backgrounds,
  selectedId,
  onSelect
}: BoardBackgroundPickerProps) {
  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="sr-only">Background</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
        <button
          type="button"
          aria-pressed={selectedId === null}
          onClick={() => {
            onSelect(null);
          }}
          className={`rounded-xl border p-2 text-left transition-colors ${
            selectedId === null
              ? 'border-accent bg-accent/10'
              : 'border-line bg-panel-2 hover:border-muted/40'
          }`}
        >
          <div className="grid aspect-square place-items-center rounded-md border border-line bg-surface text-xs text-muted">
            None
          </div>
          <span className="mt-2 flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold">None</span>
            {selectedId === null && (
              <CheckIcon className="ml-auto h-4 w-4 shrink-0 text-accent-strong" />
            )}
          </span>
        </button>
        {sortThemesByName(backgrounds).map((entry) => {
          const active = entry.id === selectedId;
          return (
            <button
              key={entry.id}
              type="button"
              aria-pressed={active}
              title={entry.name}
              onClick={() => {
                onSelect(entry.id);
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
  );
}
