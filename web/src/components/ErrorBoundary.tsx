import { Component, type ReactNode } from 'react';

import { clearChunkReloadGuard } from '../lib/chunkReload';

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly message: string | null;
}

/**
 * Catches render and lazy-load failures so the app shows a recovery panel
 * instead of unmounting to an empty page behind the backdrop.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { message: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  override render(): ReactNode {
    const { message } = this.state;
    if (message === null) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="panel max-w-md p-6 text-center">
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="mt-2 break-words text-sm text-muted">{message}</p>
          <button
            type="button"
            className="btn btn-primary mt-4"
            onClick={() => {
              clearChunkReloadGuard();
              window.location.reload();
            }}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}
