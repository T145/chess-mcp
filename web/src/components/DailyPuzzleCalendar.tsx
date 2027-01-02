import { useState } from 'react';

import type { DailyPuzzleCalendarDay } from '../../../src/shared/puzzles';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

interface DailyPuzzleCalendarProps {
  readonly days: readonly DailyPuzzleCalendarDay[];
  /** Dates completed locally or by the signed-in account. */
  readonly completed: ReadonlySet<string>;
  readonly selectedDate: string;
  readonly today: string;
  readonly onSelect: (date: string) => void;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (monthNumber ?? 1) - 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (monthNumber ?? 1) - 1 + delta, 1)).toISOString().slice(0, 7);
}

interface CalendarCell {
  readonly key: string;
  readonly date: string | null;
}

/** The dates of a YYYY-MM month, with leading blanks for the weekday offset. */
function monthCells(month: string): CalendarCell[] {
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year ?? 0, (monthNumber ?? 1) - 1, 1));
  const total = new Date(Date.UTC(year ?? 0, monthNumber ?? 1, 0)).getUTCDate();
  const blanks: CalendarCell[] = WEEKDAYS.slice(0, first.getUTCDay()).map((weekday) => ({
    key: `blank-${weekday}`,
    date: null
  }));
  const days: CalendarCell[] = [];
  for (let day = 1; day <= total; day += 1) {
    const date = `${month}-${pad(day)}`;
    days.push({ key: date, date });
  }
  return [...blanks, ...days];
}

/**
 * Month calendar for the Chess.com daily-puzzle archive. Days with a stored
 * puzzle are playable; completed days carry a check mark. The component is
 * keyed by the selected date in the page, so it opens on the selected month.
 */
export function DailyPuzzleCalendar({
  days,
  completed,
  selectedDate,
  today,
  onSelect
}: Readonly<DailyPuzzleCalendarProps>) {
  const [visibleMonth, setVisibleMonth] = useState(() => selectedDate.slice(0, 7));
  const records = new Map(days.map((day) => [day.date, day]));
  const cells = monthCells(visibleMonth);
  const currentMonth = today.slice(0, 7);
  const nextBlocked = visibleMonth >= currentMonth;

  return (
    <section className="panel p-3" aria-label="Daily puzzle calendar">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="btn btn-ghost px-2 py-1 text-xs"
          aria-label="Previous month"
          onClick={() => {
            setVisibleMonth(shiftMonth(visibleMonth, -1));
          }}
        >
          ‹
        </button>
        <p className="text-xs font-semibold">{monthLabel(visibleMonth)}</p>
        <button
          type="button"
          className="btn btn-ghost px-2 py-1 text-xs"
          aria-label="Next month"
          disabled={nextBlocked}
          onClick={() => {
            setVisibleMonth(shiftMonth(visibleMonth, 1));
          }}
        >
          ›
        </button>
      </div>

      <div className="mt-2 grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((weekday) => (
          <span key={weekday} className="text-[10px] font-semibold uppercase text-muted">
            {weekday}
          </span>
        ))}
        {cells.map((cell) => {
          if (cell.date === null) return <span key={cell.key} />;
          const date = cell.date;
          const record = records.get(date);
          const isCompleted = completed.has(date) || record?.completed === true;
          const available = record !== undefined && date <= today;
          const isSelected = date === selectedDate;
          const isToday = date === today;
          const label = `${date}${isCompleted ? ' — completed' : ''}`;
          const classes = `relative flex h-9 flex-col items-center justify-center rounded-lg border text-[11px] leading-none transition-colors ${
            isSelected
              ? 'border-accent/70 bg-accent/15 text-ink'
              : isToday
                ? 'border-accent/40 bg-panel-2 text-ink'
                : 'border-line/70 bg-panel-2 text-muted'
          } ${available ? 'hover:border-accent/60 hover:text-ink' : 'opacity-40'}`;
          const content = (
            <>
              <span>{Number(date.slice(8))}</span>
              {isCompleted && (
                <span aria-hidden className="text-[10px] font-bold text-accent-strong">
                  ✓
                </span>
              )}
            </>
          );

          return available ? (
            <button
              key={date}
              type="button"
              aria-label={label}
              aria-pressed={isSelected}
              title={record.title ?? date}
              className={classes}
              onClick={() => {
                onSelect(date);
              }}
            >
              {content}
            </button>
          ) : (
            <span key={date} aria-label={label} title={record?.title ?? date} className={classes}>
              {content}
            </span>
          );
        })}
      </div>

      <p className="mt-2 text-[10px] leading-4 text-muted">
        ✓ completed · Only stored days are playable. Chess.com publishes today&rsquo;s daily and a
        random past puzzle, so past days join the archive as they are fetched.
      </p>
    </section>
  );
}
