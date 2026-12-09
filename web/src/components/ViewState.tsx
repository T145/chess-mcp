import { Link } from '../lib/router';

/** The placeholder shown while a game or course is still loading. */
export function ViewSkeleton() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-16">
      <div className="h-8 w-52 animate-pulse rounded-lg bg-panel" />
      <div className="mt-6 aspect-square w-full max-w-2xl animate-pulse rounded-2xl bg-panel" />
    </div>
  );
}

interface NotFoundStateProps {
  readonly title: string;
  readonly description: string;
  readonly to: string;
  readonly action: string;
}

/** A missing game or course: what happened and how to get back. */
export function NotFoundState({ title, description, to, action }: Readonly<NotFoundStateProps>) {
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted">{description}</p>
      <Link to={to} className="btn btn-primary mt-6">
        {action}
      </Link>
    </div>
  );
}

interface ErrorBannerProps {
  readonly message: string | null;
  /** Spacing and text size, which differ between the game and course headers. */
  readonly className?: string;
}

/** The red banner a failed action reports through; renders nothing when clear. */
export function ErrorBanner({ message, className = '' }: Readonly<ErrorBannerProps>) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className={`rounded-lg border border-danger/40 bg-danger/10 text-red-200 ${className}`}
    >
      {message}
    </div>
  );
}
