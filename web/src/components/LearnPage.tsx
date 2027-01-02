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
import { HOW_TO_PLAY_SECTIONS, type HowToPlayBlock } from '../../../src/shared/howToPlay';
import { Link } from '../lib/router';
import { SearchIcon } from './Icons';
import { MiniBoard } from './MiniBoard';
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

/** Stable key for a guide block: its own content, never a list index. */
function blockKey(block: HowToPlayBlock): string {
  if (block.type === 'paragraph') return `p:${block.text}`;
  if (block.type === 'list') return `l:${block.items.join('|')}`;
  return `d:${block.fen}`;
}

function GuideBlock({ block }: Readonly<{ block: HowToPlayBlock }>) {
  if (block.type === 'paragraph') {
    return <p className="text-sm leading-6 text-muted">{block.text}</p>;
  }
  if (block.type === 'list') {
    return (
      <ul className="list-disc space-y-1.5 pl-5 text-sm leading-6 text-muted">
        {block.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  }
  return (
    <figure className="max-w-xs">
      <MiniBoard
        fen={block.fen}
        {...(block.highlight ? { highlight: block.highlight } : {})}
        className="w-full"
      />
      <figcaption className="mt-1.5 text-[11px] leading-5 text-muted">{block.caption}</figcaption>
    </figure>
  );
}

function HowToPlayPanel() {
  return (
    <div className="grid gap-6 p-4 sm:p-5 lg:grid-cols-[12rem_minmax(0,1fr)]">
      <nav
        aria-label="Guide sections"
        className="flex flex-wrap gap-1 lg:sticky lg:top-4 lg:flex-col lg:self-start"
      >
        {HOW_TO_PLAY_SECTIONS.map((section, index) => (
          <a
            key={section.id}
            href={`#guide-${section.id}`}
            className="flex items-baseline gap-2 rounded-md px-2 py-1 text-xs text-muted transition-colors hover:bg-white/5 hover:text-ink"
          >
            <span className="font-mono text-[10px] text-accent-strong">{index + 1}</span>
            {section.title}
          </a>
        ))}
      </nav>

      <div className="min-w-0 space-y-8">
        {HOW_TO_PLAY_SECTIONS.map((section) => (
          <section key={section.id} id={`guide-${section.id}`} className="scroll-mt-20">
            <h2 className="text-base font-semibold text-ink">{section.title}</h2>
            <p className="mt-1 text-sm leading-6 text-muted">{section.intro}</p>
            <div className="mt-3 space-y-3">
              {section.blocks.map((block) => (
                <GuideBlock key={blockKey(block)} block={block} />
              ))}
            </div>
            {section.links && section.links.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {section.links.map((link) => (
                  <Link key={link.to} to={link.to} className="btn btn-secondary py-1.5 text-xs">
                    {link.label}
                  </Link>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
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
  const [tab, setTab] = useState<LearnTab>('how-to-play');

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
