import type { OpeningInfo, PublicGame } from '../../../src/shared/protocol';
import { describeTimeControl } from '../../../src/shared/timeControl';
import { seatLabel } from '../lib/status';

function DetailRow({
  label,
  value,
  mono = false
}: Readonly<{ label: string; value: string; mono?: boolean }>) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0">{label}</dt>
      <dd
        className={`min-w-0 truncate text-right text-ink ${mono ? 'font-mono text-[11px]' : ''}`}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

/** The side panel's Info tab: the game's settings and the notes worth keeping. */
export function GameInfoTab({
  game,
  opening
}: Readonly<{ game: Readonly<PublicGame>; opening: OpeningInfo | null }>) {
  const hasAgent = game.seats.white.kind === 'llm' || game.seats.black.kind === 'llm';

  return (
    <div className="scroll-thin min-h-0 space-y-3 overflow-y-auto p-3 text-xs leading-5 text-muted lg:flex-1">
      <section>
        <h2 className="text-[11px] font-bold uppercase tracking-wider">Game info</h2>
        <dl className="mt-2 space-y-1.5">
          <DetailRow label="Game" value={game.id} mono />
          <DetailRow label="White" value={seatLabel(game.seats.white)} />
          <DetailRow label="Black" value={seatLabel(game.seats.black)} />
          <DetailRow
            label="Time control"
            value={game.clock ? describeTimeControl(game.clock) : 'Untimed'}
          />
          {opening && <DetailRow label="Opening" value={`${opening.name} (${opening.eco})`} />}
          <DetailRow label="Moves" value={`${game.moves.length} plies`} />
        </dl>
      </section>

      {game.clock && game.clock.turnStartedAt === null && game.status.phase === 'playing' && (
        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
          Clock starts once both seats are filled.
        </p>
      )}

      {game.status.phase !== 'playing' && game.lastMove?.note && (
        <section className="rounded-lg border border-line bg-panel-2 px-3 py-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink">Last move note</p>
          <p className="mt-1 leading-5">{game.lastMove.note}</p>
        </section>
      )}

      {game.status.phase !== 'playing' && (
        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
          This game is finished. Start a new one from the Games page to play again.
        </p>
      )}

      {hasAgent && game.status.phase === 'playing' && (
        <p className="rounded-lg border border-line bg-panel-2 px-3 py-2">
          Agent reasoning is revealed in the PGN once the game ends.
        </p>
      )}
    </div>
  );
}
