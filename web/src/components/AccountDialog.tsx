import { useState, type SubmitEvent } from 'react';

import type { ChessPlatform } from '../../../src/shared/protocol';
import { api } from '../lib/api';
import { clearAccount, saveAccount, type StoredAccount } from '../lib/account';
import { errorMessage } from '../lib/errors';
import { PLATFORMS, platformLabel, platformProfileUrl } from '../lib/platforms';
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
  const [linkNames, setLinkNames] = useState<Record<ChessPlatform, string>>({
    chesscom: '',
    lichess: ''
  });
  const [importCount, setImportCount] = useState(10);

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
      setError(errorMessage(cause));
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
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  /** Link a platform account and read its rating and avatar. */
  const linkAccount = async (platform: ChessPlatform): Promise<void> => {
    if (!account) return;
    const linkUsername = linkNames[platform].trim();
    if (linkUsername.length === 0) {
      setError(`Enter your ${platformLabel(platform)} username.`);
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { profile } = await api.linkProfile(account.id, platform, linkUsername);
      const next = saveAccount(profile);
      setImageUrl(next.imageUrl ?? '');
      onChange(next);
      setLinkNames((current) => ({ ...current, [platform]: '' }));
      setNotice(`${platformLabel(platform)} linked.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const unlinkAccount = async (platform: ChessPlatform): Promise<void> => {
    if (!account) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { profile } = await api.unlinkProfile(account.id, platform);
      const next = saveAccount(profile);
      setImageUrl(next.imageUrl ?? '');
      onChange(next);
      setNotice(`${platformLabel(platform)} unlinked.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  /** Pull finished games from a linked account into the local store. */
  const importPlatformGames = async (platform: ChessPlatform): Promise<void> => {
    if (!account) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.importGames(account.id, platform, importCount);
      const label = platformLabel(platform);
      if (result.imported > 0) {
        const skipped =
          result.skipped > 0 ? ` ${result.skipped} were already saved or unsupported.` : '';
        setNotice(
          `Imported ${result.imported} ${label} games.${skipped} Close this dialog to review them.`
        );
      } else {
        setNotice(
          result.skipped > 0
            ? `No new ${label} games: ${result.skipped} were already saved or unsupported.`
            : `No finished ${label} games were available to import.`
        );
      }
    } catch (cause) {
      setError(errorMessage(cause));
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
      setError(errorMessage(cause));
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
                  onChange={(event) => {
                    setImageUrl(event.target.value);
                  }}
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
                    onClick={() => {
                      setImageUrl('');
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-[11px] leading-4 text-muted">
                PNG, JPEG, WebP, or GIF up to 256 KB. Uploads are stored with your local account.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-panel-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                Linked accounts
              </span>
              <label className="flex items-center gap-1.5 text-[11px] text-muted">
                Import
                <select
                  className="input px-1.5 py-0.5 text-[11px]"
                  value={importCount}
                  aria-label="Games to import"
                  onChange={(event) => {
                    setImportCount(Number(event.target.value));
                  }}
                >
                  {[5, 10, 20].map((count) => (
                    <option key={count} value={count}>
                      {count} games
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="mt-1 text-[11px] leading-4 text-muted">
              Link Chess.com or Lichess to show its rating beside your username, use its picture
              when you have none, and import finished games for review.
            </p>

            <div className="mt-2 space-y-2">
              {PLATFORMS.map(({ id, label }) => {
                const link = account.links.find((entry) => entry.platform === id);
                return (
                  <div key={id} className="rounded-lg border border-line/70 bg-panel/40 p-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-ink">{label}</span>
                      {link && link.rating !== null ? (
                        <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-semibold text-accent">
                          {link.rating} {link.ratingType ?? 'rating'}
                        </span>
                      ) : link ? (
                        <span className="text-[11px] text-muted">Unrated</span>
                      ) : null}
                    </div>

                    {link ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        {link.avatarUrl ? (
                          <ProfileAvatar
                            name={link.username}
                            imageUrl={link.avatarUrl}
                            className="h-6 w-6 text-[10px]"
                          />
                        ) : null}
                        <a
                          className="min-w-0 truncate text-xs font-medium text-ink underline-offset-2 hover:underline"
                          href={platformProfileUrl(id, link.username)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          @{link.username}
                        </a>
                        <button
                          type="button"
                          className="btn btn-secondary px-2.5 py-1.5 text-xs"
                          onClick={() => void importPlatformGames(id)}
                          disabled={busy}
                        >
                          Import games
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost px-2.5 py-1.5 text-xs"
                          onClick={() => void unlinkAccount(id)}
                          disabled={busy}
                        >
                          Unlink
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1.5 flex items-center gap-2">
                        <input
                          className="input min-w-0 flex-1"
                          value={linkNames[id]}
                          onChange={(event) => {
                            setLinkNames((current) => ({ ...current, [id]: event.target.value }));
                          }}
                          maxLength={50}
                          placeholder={`${label} username`}
                          aria-label={`${label} username`}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary px-2.5 py-1.5 text-xs"
                          onClick={() => void linkAccount(id)}
                          disabled={busy}
                        >
                          Link
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
              Display name
            </span>
            <input
              className="input"
              value={renameTo}
              onChange={(event) => {
                setRenameTo(event.target.value);
              }}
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
              onClick={() => {
                setMode('signin');
              }}
              aria-pressed={mode === 'signin'}
            >
              Sign in
            </button>
            <button
              type="button"
              className={modeClass(mode === 'signup')}
              onClick={() => {
                setMode('signup');
              }}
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
              onChange={(event) => {
                setUsername(event.target.value);
              }}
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
                onChange={(event) => {
                  setDisplayName(event.target.value);
                }}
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
              onChange={(event) => {
                setPassword(event.target.value);
              }}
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
