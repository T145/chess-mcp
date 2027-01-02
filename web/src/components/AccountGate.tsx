import type { ReactNode } from 'react';

import type { StoredAccount } from '../lib/account';

export type AccountGatePurpose = 'overview' | 'training';

interface GateCopy {
  readonly signedOutTitle: string;
  readonly signedOutBody: string;
  readonly unlinkedBody: string;
}

const COPY: Readonly<Record<AccountGatePurpose, GateCopy>> = {
  overview: {
    signedOutTitle: 'Sign in to see your overview',
    signedOutBody:
      'Your player overview is built from a linked Chess.com or Lichess account. Sign in or create a local account from the sidebar, then link a platform account.',
    unlinkedBody:
      'Link a Chess.com or Lichess account in your profile to see your player overview. Games you have played on the platform are read from its public API; nothing is posted there.'
  },
  training: {
    signedOutTitle: 'Sign in to build your training plan',
    signedOutBody:
      'Your training plan is built from a linked Chess.com or Lichess account and your recent games. Sign in or create a local account from the sidebar, then link a platform account.',
    unlinkedBody:
      'Link a Chess.com or Lichess account in your profile to build your training plan. Your plan reads recent platform games, completed game reviews, and puzzle stats; nothing is posted there.'
  }
};

function GatePanel({
  title,
  children,
  actionLabel,
  onAction
}: Readonly<{
  title: string;
  children: string;
  actionLabel: string;
  onAction: () => void;
}>) {
  return (
    <div className="panel p-6">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{children}</p>
      <button type="button" className="btn btn-primary mt-4" onClick={onAction}>
        {actionLabel}
      </button>
    </div>
  );
}

interface AccountGateProps {
  readonly purpose: AccountGatePurpose;
  readonly account: StoredAccount | null;
  /** Opens the account dialog so a signed-out or unlinked visitor can fix it. */
  readonly onOpenAccount: () => void;
  readonly children: ReactNode;
}

/**
 * The sign-in and platform-link gates shared by the Player overview and the
 * training plan. Renders the page content only when an account is signed in
 * and has at least one linked Chess.com or Lichess account.
 */
export function AccountGate({ purpose, account, onOpenAccount, children }: AccountGateProps) {
  const copy = COPY[purpose];
  if (account === null) {
    return (
      <GatePanel title={copy.signedOutTitle} actionLabel="Sign in" onAction={onOpenAccount}>
        {copy.signedOutBody}
      </GatePanel>
    );
  }
  if (account.links.length === 0) {
    return (
      <GatePanel
        title="Link a Chess.com or Lichess account"
        actionLabel="Open account"
        onAction={onOpenAccount}
      >
        {copy.unlinkedBody}
      </GatePanel>
    );
  }
  return children;
}
