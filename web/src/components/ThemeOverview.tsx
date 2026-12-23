import type { ReactNode } from 'react';

/** The credit fields every board, backdrop and piece set carries. */
export interface ThemeOverviewData {
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly source: string;
  readonly sourceUrl: string;
}

interface ThemeOverviewProps {
  readonly theme: ThemeOverviewData | null;
  /** The set this one recolours, named, when the theme is a colour variant. */
  readonly basedOn?: string;
}

function Field({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="flex gap-2">
      <dt className="w-16 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </div>
  );
}

function CreditLink({ href, text }: Readonly<{ href: string; text: string }>) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
      {text}
    </a>
  );
}

/** Beneath the preview: what the chosen theme is called and who to credit for it. */
export function ThemeOverview({ theme, basedOn }: ThemeOverviewProps) {
  if (theme === null) {
    return (
      <section className="mt-4 rounded-xl border border-line bg-panel p-3">
        <h2 className="text-sm font-semibold tracking-tight">None</h2>
        <p className="mt-1 text-xs text-muted">No backdrop behind the board.</p>
      </section>
    );
  }

  return (
    <section
      aria-label={`${theme.name} credit`}
      className="mt-4 rounded-xl border border-line bg-panel p-3"
    >
      <h2 className="text-sm font-semibold tracking-tight">{theme.name}</h2>
      <dl className="mt-2 flex flex-col gap-1 text-xs">
        <Field label="Author">{theme.author}</Field>
        <Field label="License">
          <CreditLink href={theme.licenseUrl} text={theme.license} />
        </Field>
        <Field label="Source">
          <CreditLink href={theme.sourceUrl} text={theme.source} />
        </Field>
        {basedOn !== undefined && <Field label="Recolour of">{basedOn}</Field>}
      </dl>
    </section>
  );
}
