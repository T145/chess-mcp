import { useEffect, useMemo, useState, type SubmitEvent } from 'react';

import type { CourseColor } from '../../../src/shared/course';
import { isMainOpening, openingSide, type OpeningLine } from '../../../src/shared/openings';
import { api } from '../lib/api';
import { saveCourseToken } from '../lib/courseAuth';
import { errorMessage } from '../lib/errors';
import { mergeCourse } from '../lib/live';
import { loadOpeningCatalog, useOpeningCatalog } from '../lib/openings';
import { getPlayerName, setPlayerName } from '../lib/player';
import { navigate } from '../lib/router';
import { Dialog } from './Dialog';

const OPENING_MODES: Array<{ value: 'main' | 'all'; label: string }> = [
  { value: 'main', label: 'Main openings' },
  { value: 'all', label: 'All variations' }
];

const SIDES: Array<{ value: CourseColor; label: string; hint: string }> = [
  { value: 'white', label: 'White', hint: 'Learn the line as White' },
  { value: 'black', label: 'Black', hint: 'Learn the line as Black' }
];

export function NewCourseDialog({
  open,
  onClose
}: Readonly<{ open: boolean; onClose: () => void }>) {
  const [name, setName] = useState(getPlayerName());
  const [title, setTitle] = useState('');
  const [side, setSide] = useState<CourseColor>('white');
  const [mode, setMode] = useState<'main' | 'all'>('main');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<OpeningLine | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const catalog = useOpeningCatalog();

  useEffect(() => {
    if (open) void loadOpeningCatalog();
  }, [open]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!catalog || needle.length < 2) return [];
    if (selected && needle === selected.name.toLowerCase()) return [];
    return catalog
      .filter((entry) => mode === 'all' || isMainOpening(entry))
      .filter(
        (entry) =>
          entry.name.toLowerCase().includes(needle) || entry.eco.toLowerCase().includes(needle)
      )
      .slice(0, 8);
  }, [catalog, query, selected, mode]);

  const choose = (entry: Readonly<OpeningLine>): void => {
    setSelected(entry);
    setQuery(entry.name);
    setSide(openingSide(entry.name, entry.moves));
    if (!title.trim()) setTitle(entry.name);
  };

  const clearOpening = (): void => {
    if (selected && title.trim() === selected.name) setTitle('');
    setSelected(null);
    setQuery('');
    setSide('white');
  };

  const changeMode = (next: 'main' | 'all'): void => {
    setMode(next);
    if (next === 'main' && selected && !isMainOpening(selected)) clearOpening();
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const trimmed = name.trim() || 'Player';
      setPlayerName(trimmed);
      const created = await api.createCourse({
        name: trimmed,
        side,
        ...(title.trim() ? { title: title.trim() } : {}),
        opening: selected ? { eco: selected.eco, name: selected.name, moves: selected.moves } : null
      });
      saveCourseToken(created.course.id, created.token);
      mergeCourse(created.course);
      onClose();
      navigate(`/course/${created.course.id}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="New course">
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Your name
          </span>
          <input
            className="input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            maxLength={40}
            placeholder="Player"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Course title
          </span>
          <input
            className="input"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            maxLength={120}
            placeholder="Optional — named after the opening"
          />
        </label>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Opening
            </span>
            {selected && (
              <button
                type="button"
                className="text-[11px] text-accent-strong"
                onClick={clearOpening}
              >
                Clear
              </button>
            )}
          </div>
          <div className="mb-2 inline-flex rounded-lg border border-line bg-panel-2 p-0.5">
            {OPENING_MODES.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  changeMode(option.value);
                }}
                aria-pressed={mode === option.value}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  mode === option.value ? 'bg-accent/15 text-ink' : 'text-muted hover:text-ink'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <input
            className="input"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              if (selected && event.target.value !== selected.name) {
                if (title.trim() === selected.name) setTitle('');
                setSelected(null);
                setSide('white');
              }
            }}
            placeholder={
              catalog
                ? mode === 'main'
                  ? 'Search a common opening, e.g. "Queen\'s Gambit"'
                  : 'Search name or ECO, e.g. "Najdorf" or "B90"'
                : 'Loading catalog…'
            }
            disabled={!catalog}
          />
          {matches.length > 0 && (
            <ul className="mt-1.5 max-h-56 space-y-1 overflow-y-auto rounded-lg border border-line bg-panel-2 p-1">
              {matches.map((entry) => (
                <li key={`${entry.eco}:${entry.name}`}>
                  <button
                    type="button"
                    className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-white/10"
                    onClick={() => {
                      choose(entry);
                    }}
                  >
                    <span className="font-semibold text-ink">{entry.name}</span>
                    <span className="ml-1.5 text-muted">
                      {entry.eco} · {openingSide(entry.name, entry.moves)}
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[11px] text-muted">
                      {entry.moves.join(' ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {selected && (
            <p className="mt-1.5 rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-1.5 text-[11px] text-muted">
              <span className="font-semibold text-ink">{selected.name}</span> ({selected.eco}, learn
              as {side}) · <span className="font-mono">{selected.moves.join(' ')}</span>
            </p>
          )}
          {!selected && (
            <p className="mt-1.5 text-[11px] leading-4 text-muted">
              {mode === 'main'
                ? 'Main openings shows family-level names only. Choose "All variations" to browse every named sideline.'
                : 'All variations includes every named sideline in the dataset.'}{' '}
              Leave empty for a free-form course.
            </p>
          )}
        </div>

        {!selected && query.trim().length === 0 && (
          <fieldset>
            <legend className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
              Learn as
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {SIDES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setSide(option.value);
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    side === option.value
                      ? 'border-accent/70 bg-accent/10'
                      : 'border-line bg-panel-2 hover:border-slate-500/60'
                  }`}
                >
                  <span className="block text-sm font-semibold">{option.label}</span>
                  <span className="mt-0.5 block text-[11px] text-muted">{option.hint}</span>
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-4 text-muted">
              Free-form course: pick the colour you play. Choosing an opening sets this
              automatically.
            </p>
          </fieldset>
        )}

        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs leading-5 text-muted">
          After creating, you get a copy-paste prompt for the authoring agent. It uses the separate
          course MCP endpoint; the agent that plays your games never sees those tools.
        </p>

        {error && (
          <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-red-200">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create course'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
