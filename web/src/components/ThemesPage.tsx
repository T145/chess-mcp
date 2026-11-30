import { ThemePicker } from './ThemePicker';

export function ThemesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-14 sm:px-6">
      <section className="py-10 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Board & pieces</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">
          Choose the piece set used on every board. Your choice follows this browser, and
          signing in saves it to your account so it returns on any device pointed at this
          server. Board colours, coordinates, and other customization options will live here
          as they are added.
        </p>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
          Piece sets
        </h2>
        <ThemePicker />
      </section>
    </div>
  );
}
