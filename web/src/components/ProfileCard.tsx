import type { StoredAccount } from '../lib/account';
import { bestLinkedRating, platformRatingTitle } from '../lib/platforms';
import { LogOutIcon } from './Icons';
import { ProfileAvatar } from './ProfileAvatar';

interface ProfileCardProps {
  readonly account: StoredAccount | null;
  /** Icon-only rendering for the collapsed sidebar. */
  readonly compact: boolean;
  readonly busy: boolean;
  /** Open the account dialog: sign in, create an account, or edit the profile. */
  readonly onOpen: () => void;
  readonly onSignOut: () => void;
}

/**
 * The account strip at the top of the sidebar. It is the single entry point
 * for signing in and out; the account dialog holds the credentials form and
 * the avatar picker.
 */
export function ProfileCard({
  account,
  compact,
  busy,
  onOpen,
  onSignOut
}: Readonly<ProfileCardProps>) {
  // The strongest linked rating is the one the sidebar can afford to show;
  // the account dialog lists every link in full.
  const ratingLink = account ? bestLinkedRating(account.links) : null;
  const rating = ratingLink?.rating ?? null;

  if (compact) {
    return (
      <div className="flex shrink-0 justify-center border-b border-line/80 px-2 py-2">
        <button
          type="button"
          onClick={onOpen}
          className="rounded-full transition-shadow hover:ring-2 hover:ring-accent/50"
          aria-label={account ? `Account: ${account.name}` : 'Sign in'}
          title={account ? `${account.name} — account` : 'Sign in'}
        >
          <ProfileAvatar
            name={account?.name ?? ''}
            imageUrl={account?.imageUrl ?? null}
            className="h-9 w-9 text-xs"
          />
        </button>
      </div>
    );
  }

  return (
    <div className="shrink-0 border-b border-line/80 p-2">
      {account ? (
        <div className="flex items-center gap-1 rounded-xl border border-line/80 bg-panel/60 p-1.5">
          <button
            type="button"
            onClick={onOpen}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left transition-colors hover:bg-white/5"
            title="Account settings"
          >
            <ProfileAvatar
              name={account.name}
              imageUrl={account.imageUrl}
              className="h-8 w-8 text-xs"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold leading-4 text-ink">
                {account.name}
              </span>
              <span className="block truncate text-[10px] leading-3 text-muted">
                {account.username ? `@${account.username}` : 'Local account'}
                {rating !== null && ratingLink ? (
                  <span
                    className="ml-1 font-semibold text-accent"
                    title={platformRatingTitle(ratingLink)}
                  >
                    · {rating}
                  </span>
                ) : null}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            disabled={busy}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-ink disabled:opacity-40"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOutIcon className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          className="flex w-full items-center gap-2 rounded-xl border border-dashed border-line px-2 py-1.5 text-left transition-colors hover:border-accent/50 hover:bg-white/5"
          title="Sign in or create an account"
        >
          <ProfileAvatar name="" imageUrl={null} className="h-8 w-8 text-xs" />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold leading-4 text-ink">Sign in</span>
            <span className="block truncate text-[10px] leading-3 text-muted">
              Keep your identity
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
