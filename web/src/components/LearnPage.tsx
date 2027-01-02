import { useMemo, useState } from 'react';

import {
  GLOSSARY_CATEGORIES,
  GLOSSARY_ENTRIES,
  findGlossaryEntry,
  isGlossaryCategory,
  searchGlossary,
  type GlossaryCategory,
  type GlossaryEntry
} from '../../../src/shared/glossary';
import { SearchIcon } from './Icons';
import { PanelTabs, type PanelTab } from './PanelTabs';

type LearnTab = 'how-to-play' | 'glossary';

const TABS: readonly PanelTab<LearnTab>[] = [
  { id: 'how-to-play', label: 'How to play' },
  { id: 'glossary', label: 'Glossary' }
];

/** Alphabetical bucket for a term: its first letter, or '#' for anything else. */
function letterOf(term: string): string {
  const first = term.trim().charAt(0).toUpperCase();
  return /[A-Z]/u.test(first) ? first : '#';
}

interface TermGroup {
  readonly letter: string;
  readonly entries: readonly GlossaryEntry[];
}

/** Group already-sorted entries by first letter, preserving their order. */
function groupByLetter(entries: readonly GlossaryEntry[]): TermGroup[] {
  const buckets = new Map<string, GlossaryEntry[]>();
  for (const entry of entries) {
    const letter = letterOf(entry.term);
    const bucket = buckets.get(letter);
    if (bucket) bucket.push(entry);
    else buckets.set(letter, [entry]);
  }
  return [...buckets.entries()].map(([letter, list]) => ({ letter, entries: list }));
}

function GlossaryCard({
  entry,
  onShowTerm
}: Readonly<{ entry: GlossaryEntry; onShowTerm: (entry: GlossaryEntry) => void }>) {
  const related = (entry.seeAlso ?? [])
    .map((id) => findGlossaryEntry(id))
    .filter((target): target is GlossaryEntry => target !== null);

  return (
    <article
      id={`term-${entry.id}`}
      className="scroll-mt-20 rounded-xl border border-line/70 bg-panel-2/50 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">{entry.term}</h3>
        <span className="chip">{entry.category}</span>
      </div>
      <p className="mt-1.5 text-sm leading-6 text-muted">{entry.definition}</p>
      {related.length > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
          <span>See also:</span>
          {related.map((target) => (
            <a
              key={target.id}
              href={`#term-${target.id}`}
              className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
              onClick={(event) => {
                event.preventDefault();
                onShowTerm(target);
              }}
            >
              {target.term}
            </a>
          ))}
        </p>
      )}
    </article>
  );
}

function HowToPlayPanel() {
  return (
    <div className="p-6 text-sm leading-6 text-muted">
      <p>The step-by-step beginner&apos;s guide to the rules and to playing here is on its way.</p>
    </div>
  );
}

function GlossaryPanel() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<GlossaryCategory | ''>('');
  const results = useMemo(
    () => searchGlossary(query, category === '' ? null : category),
    [query, category]
  );
  const groups = useMemo(() => groupByLetter(results), [results]);

  const showTerm = (entry: Readonly<GlossaryEntry>): void => {
    setCategory('');
    setQuery(entry.term);
  };

  const clearFilters = (): void => {
    setQuery('');
    setCategory('');
  };

  return (
    <>
      <div className="border-b border-line p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search glossary</span>
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="search"
              className="input w-full pl-8"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              placeholder="Search terms and definitions…"
              aria-label="Search glossary"
            />
          </label>
          <label className="flex shrink-0 items-center gap-2 text-xs text-muted">
            Category
            <select
              className="input"
              value={category}
              aria-label="Category"
              onChange={(event) => {
                const value = event.target.value;
                setCategory(isGlossaryCategory(value) ? value : '');
              }}
            >
              <option value="">All categories</option>
              {GLOSSARY_CATEGORIES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-2 text-[11px] text-muted" aria-live="polite">
          {results.length} of {GLOSSARY_ENTRIES.length} terms
        </p>
      </div>

      <div className="p-4">
        {groups.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted">
            <p>
              No terms match “{query}”{category === '' ? '' : ` in ${category}`}.
            </p>
            <button type="button" className="btn btn-secondary mt-3" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {groups.map((group) => (
              <section key={group.letter} aria-labelledby={`glossary-letter-${group.letter}`}>
                <h2
                  id={`glossary-letter-${group.letter}`}
                  className="mb-2 text-xs font-bold uppercase tracking-widest text-accent-strong"
                >
                  {group.letter}
                </h2>
                <div className="grid gap-2.5 md:grid-cols-2">
                  {group.entries.map((entry) => (
                    <GlossaryCard key={entry.id} entry={entry} onShowTerm={showTerm} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/**
 * Reference material: a beginner's guide to how chess works and how to play it
 * here, plus a searchable glossary of chess terms.
 */
export function LearnPage() {
  const [tab, setTab] = useState<LearnTab>('glossary');

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Learn</h1>
        <p className="mt-1 text-sm text-muted">
          A searchable glossary of chess terms and a beginner&apos;s guide to the game.
        </p>
      </header>

      <div className="panel overflow-hidden">
        <PanelTabs tabs={TABS} active={tab} onSelect={setTab} size="sm" />
        {tab === 'how-to-play' ? <HowToPlayPanel /> : <GlossaryPanel />}
      </div>
    </div>
  );
}
