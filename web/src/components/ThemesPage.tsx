import { BoardPicker } from './BoardPicker';
import { PieceThemePicker } from './PieceThemePicker';

export function ThemesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-14 sm:px-6">
      <section className="py-10 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Board & pieces</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">
          Choose the board, the backdrop behind it, and the piece set used everywhere. Your
          choices follow this browser, and signing in saves them to your account so they return
          on any device pointed at this server.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
          Appearance
        </h2>
        <BoardPicker />
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
          Piece sets
        </h2>
        <PieceThemePicker />
      </section>
    </div>
  );
}
