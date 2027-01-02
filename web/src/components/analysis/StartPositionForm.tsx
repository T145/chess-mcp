import { useState, type SubmitEvent } from 'react';

import { isStandardStart } from '../../../../src/shared/openings';
import { checkAnalysisStartFen } from '../../lib/startPosition';
import { MiniBoard } from '../MiniBoard';

interface StartPositionFormProps {
  /** The FEN the analysis board currently starts from. */
  readonly startFen: string;
  /** Apply a normalised custom starting FEN (callers remount via `key`). */
  readonly onApply: (fen: string) => void;
  /** Return the board to the standard initial position. */
  readonly onReset: () => void;
}

/** Collapsible FEN entry that moves the analysis board's starting position. */
export function StartPositionForm({
  startFen,
  onApply,
  onReset
}: Readonly<StartPositionFormProps>) {
  const standard = isStandardStart(startFen);
  const [value, setValue] = useState(() => (standard ? '' : startFen));
  const check = checkAnalysisStartFen(value);

  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (check.fen === null || check.error !== null) return;
    onApply(check.fen);
  };

  return (
    <details className="shrink-0 border-t border-line">
      <summary className="cursor-pointer select-none px-3 py-2 text-[11px] font-semibold text-muted">
        Starting position · {standard ? 'Standard' : 'Custom FEN'}
      </summary>
      <form className="space-y-2 px-3 pb-2" onSubmit={submit}>
        <div className="flex items-start gap-2">
          <input
            className="input font-mono text-[11px]"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
            }}
            maxLength={200}
            placeholder="Paste a FEN to analyse from that position"
            aria-label="Starting FEN"
            aria-invalid={check.error !== null}
          />
          <button
            type="submit"
            className="btn btn-secondary shrink-0 px-2.5 py-1.5 text-xs"
            disabled={check.fen === null}
          >
            Set
          </button>
          {!standard && (
            <button
              type="button"
              className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-xs"
              onClick={() => {
                setValue('');
                onReset();
              }}
            >
              Standard
            </button>
          )}
        </div>
        {check.error && <p className="text-[11px] leading-4 text-danger">{check.error}</p>}
        {check.fen !== null && <MiniBoard fen={check.fen} className="w-28" />}
      </form>
    </details>
  );
}
