import {
  moveOutcome,
  pieceCount,
  TABLEBASE_MAX_PIECES,
  tablebaseWinner,
  type TablebaseMove,
  type TablebaseProbe
} from '../../../../src/shared/tablebase';
import { fenTurn } from '../../lib/analysis';
import { useTablebase } from '../../lib/useTablebase';
import { SanGlyphs } from './SanMoves';

/** How many of the ranked moves fit beside the board. */
const VISIBLE_MOVES = 5;

function magnitude(value: number | null): string | null {
  return value === null ? null : String(Math.abs(value));
}

function moveDetails(move: Readonly<TablebaseMove>): string {
  const parts: string[] = [moveOutcome(move.category)];
  const dtz = magnitude(move.dtz);
  const dtm = magnitude(move.dtm);
  if (dtz !== null) parts.push(`DTZ ${dtz}`);
  if (dtm !== null) parts.push(`DTM ${dtm}`);
  if (move.checkmate) parts.push('mate');
  return parts.join(' · ');
}

/** Headline for the probe from White's side, plus its distances. */
function probeHeadline(probe: Readonly<TablebaseProbe>, fen: string): string {
  const winner = tablebaseWinner(probe, fenTurn(fen));
  const headline = winner === null ? 'Draw' : winner === 'white' ? 'White wins' : 'Black wins';
  const parts = [headline, `category ${probe.category}`];
  const dtz = magnitude(probe.dtz);
  const dtm = magnitude(probe.dtm);
  if (dtz !== null) parts.push(`DTZ ${dtz}`);
  if (dtm !== null) parts.push(`DTM ${dtm}`);
  return parts.join(' · ');
}

/**
 * Endgame tablebase verdict and best moves for positions with seven pieces or
 * fewer. Renders nothing outside that range, so the analysis panel stays quiet
 * during the opening and middlegame.
 */
export function TablebasePanel({
  fen,
  onPlayUci
}: Readonly<{ fen: string; onPlayUci: (uci: string) => void }>) {
  const pieces = pieceCount(fen);
  const withinTablebase = pieces <= TABLEBASE_MAX_PIECES;
  const { tablebase, loading, error } = useTablebase(fen, withinTablebase);
  if (!withinTablebase) return null;

  const turn = fenTurn(fen);
  return (
    <section
      aria-label="Tablebase"
      className="shrink-0 space-y-1 border-t border-line px-3 py-1.5 text-[11px]"
    >
      <div className="flex items-baseline gap-2">
        <span className="font-semibold text-ink">Tablebase</span>
        <span className="text-muted">{pieces} pieces</span>
      </div>
      {error !== null && <p className="text-danger">{error}</p>}
      {tablebase === null && loading && <p className="text-muted">Probing the tablebase…</p>}
      {tablebase !== null && (
        <>
          <p className="font-semibold text-ink">{probeHeadline(tablebase, fen)}</p>
          {tablebase.moves.length > 0 && (
            <ul className="space-y-0.5">
              {tablebase.moves.slice(0, VISIBLE_MOVES).map((move) => (
                <li key={move.uci}>
                  <button
                    type="button"
                    title={`Play ${move.san}`}
                    className="flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-white/5"
                    onClick={() => {
                      onPlayUci(move.uci);
                    }}
                  >
                    <span className="shrink-0 text-[12px] text-ink">
                      <SanGlyphs san={move.san} color={turn} />
                    </span>
                    <span className="ml-auto shrink-0 tabular-nums text-muted">
                      {moveDetails(move)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
