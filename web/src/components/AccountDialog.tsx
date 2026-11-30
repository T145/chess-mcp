import { useState, type SubmitEvent } from 'react';

import { api } from '../lib/api';
import { clearAccount, saveAccount, type StoredAccount } from '../lib/account';
import { Dialog } from './Dialog';
import { ProfileAvatar } from './ProfileAvatar';

type AuthMode = 'signin' | 'signup';

/** Uploads are inlined as data URLs, so keep them small enough for the DB row. */
const MAX_IMAGE_BYTES = 256 * 1024;
const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

interface AccountDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly account: StoredAccount | null;
  readonly onChange: (account: StoredAccount | null) => void;
}

function modeClass(active: boolean): string {
  return `flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
    active ? 'bg-accent/15 text-ink' : 'text-muted hover:bg-white/5 hover:text-ink'
  }`;
}

/**
 * Sign-up/sign-in and account management. The password is posted over the local
 * connection and immediately replaced by an HttpOnly session cookie, so it is
 * never stored in the browser.
 */
export function AccountDialog({ open, onClose, account, onChange }: AccountDialogProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [renameTo, setRenameTo] = useState(account?.name ?? '');
  const [imageUrl, setImageUrl] = useState(account?.imageUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submitAuth = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signup') {
        const created = await api.signup({
          username: username.trim(),
          password,
          ...(displayName.trim() ? { name: displayName.trim() } : {})
        });
        onChange(saveAccount(created.profile));
      } else {
        const signedIn = await api.signin({ username: username.trim(), password });
        onChange(saveAccount(signedIn.profile));
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const submitRename = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!account) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { profile } = await api.updateProfile(account.id, {
        name: renameTo.trim() || account.name,
        imageUrl: imageUrl.trim() || null
      });
      const next = saveAccount(profile);
      setRenameTo(next.name);
      setImageUrl(next.imageUrl ?? '');
      onChange(next);
      setNotice('Profile saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  /** Inline a picked file as a data URL so the avatar needs no upload route. */
  const pickImage = (file: File | undefined): void => {
    if (!file) return;
    setError(null);
    setNotice(null);
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file (PNG, JPEG, WebP, or GIF).');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Images must be 256 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.addEventListener(
      'load',
      () => {
        if (typeof reader.result === 'string') setImageUrl(reader.result);
      },
      { once: true }
    );
    reader.addEventListener(
      'error',
      () => {
        setError('Could not read that image.');
      },
      { once: true }
    );
    reader.readAsDataURL(file);
  };

  const signOut = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await api.signout();
      clearAccount();
      onChange(null);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  /** A data URL is shown as an upload, so the URL field only holds remote links. */
  const remoteImage = imageUrl.startsWith('data:') ? '' : imageUrl;

  return (
    <Dialog open={open} onClose={onClose} title={account ? 'Your account' : 'Sign in'}>
      {account ? (
        <form onSubmit={(event) => void submitRename(event)} className="space-y-4">
          <div className="rounded-xl border border-accent/40 bg-accent/10 px-3 py-2.5 text-[11px] leading-4">
            <p className="text-sm font-semibold text-ink">
              Signed in as {account.name}
              {account.username && (
                <span className="ml-1 font-normal text-muted">@{account.username}</span>
              )}
            </p>
            <p className="mt-1 text-muted">
              Profile <span className="font-mono">{account.id}</span>. New games and joins
              automatically use this account, and the session survives a browser restart.
            </p>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 p-3">
            <ProfileAvatar
              name={renameTo || account.name}
              imageUrl={imageUrl}
              className="h-14 w-14 text-lg"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Profile image URL
                </span>
                <input
                  className="input"
                  value={remoteImage}
                  onChange={(event) => { setImageUrl(event.target.value); }}
                  maxLength={2000}
                  placeholder={imageUrl.startsWith('data:') ? 'Uploaded image' : 'https://…'}
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn btn-secondary cursor-pointer px-2.5 py-1.5 text-xs">
                  Upload image
                  <input
                    type="file"
                    accept={IMAGE_ACCEPT}
                    className="sr-only"
                    onChange={(event) => {
                      pickImage(event.target.files?.[0]);
                      // Clear it so picking the same file again still fires change.
                      event.target.value = '';
                    }}
                  />
                </label>
                {imageUrl && (
                  <button
                    type="button"
                    className="btn btn-ghost px-2.5 py-1.5 text-xs"
                    onClick={() => { setImageUrl(''); }}
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-[11px] leading-4 text-muted">
                PNG, JPEG, WebP, or GIF up to 256 KB. Uploads are stored with your local
                account.
              </p>
            </div>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
              Display name
            </span>
            <input
              className="input"
              value={renameTo}
              onChange={(event) => { setRenameTo(event.target.value); }}
              maxLength={40}
              placeholder={account.name}
            />
          </label>

          {notice && (
            <p className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-ink">
              {notice}
            </p>
          )}
          {error && (
            <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-red-200">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              className="text-[11px] font-semibold text-muted underline-offset-2 hover:text-red-300 hover:underline"
              onClick={() => void signOut()}
              disabled={busy}
            >
              Sign out
            </button>
            <div className="flex gap-2">
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
                Close
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save profile'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <form onSubmit={(event) => void submitAuth(event)} className="space-y-4">
          <div className="flex rounded-xl border border-line bg-panel-2 p-1">
            <button
              type="button"
              className={modeClass(mode === 'signin')}
              onClick={() => { setMode('signin'); }}
              aria-pressed={mode === 'signin'}
            >
              Sign in
            </button>
            <button
              type="button"
              className={modeClass(mode === 'signup')}
              onClick={() => { setMode('signup'); }}
              aria-pressed={mode === 'signup'}
            >
              Create account
            </button>
          </div>

          <p className="text-[11px] leading-4 text-muted">
            Accounts are local to this machine. Your password is salted and hashed on the server;
            the browser only keeps an HttpOnly session cookie.
          </p>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
              Username
            </span>
            <input
              className="input"
              value={username}
              onChange={(event) => { setUsername(event.target.value); }}
              maxLength={24}
              autoComplete="username"
              placeholder="alice"
            />
          </label>

          {mode === 'signup' && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                Display name
              </span>
              <input
                className="input"
                value={displayName}
                onChange={(event) => { setDisplayName(event.target.value); }}
                maxLength={40}
                placeholder="Alice"
              />
            </label>
          )}

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
              Password
            </span>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(event) => { setPassword(event.target.value); }}
              maxLength={200}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              placeholder={mode === 'signup' ? 'At least 8 characters' : ''}
            />
          </label>

          {error && (
            <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-red-200">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

