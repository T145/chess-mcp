import { useState, type MouseEventHandler } from 'react';

import type { Color, PlatformGamePreview } from '../../../src/shared/protocol';
import {
  favoriteKey,
  formatPlayedAt,
  formatRatingDiff,
  outcomeFor,
  playerColorOf,
  resultBadgeColor,
  scoreFor,
  timeClassLabel,
  type GameOutcome
} from '../lib/importGames';
import { platformLabel } from '../lib/platforms';
import { Link } from '../lib/router';
import { BookIcon, HeartIcon, StopwatchIcon, UserIcon } from './Icons';
import { MiniBoard } from './MiniBoard';

interface PlayerLineProps {
  readonly color: Color;
  readonly name: string;
  readonly rating: number | null;
  readonly ratingDiff: number | null;
  /** Account picture for the linked user's own seat; null shows an initial. */
  readonly avatarUrl: string | null;
}

function PlayerLine({ color, name, rating, ratingDiff, avatarUrl }: Readonly<PlayerLineProps>) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const initial = name.trim().charAt(0).toUpperCase();
  // Remember which URL failed, so a newly picked picture is tried again.
  const src = avatarUrl !== null && avatarUrl !== '' && avatarUrl !== brokenUrl ? avatarUrl : null;
  const diffClass =
    ratingDiff === null || ratingDiff === 0
      ? 'text-muted'
      : ratingDiff > 0
        ? 'text-accent-strong'
        : 'text-red-300';

  return (
    <div className="flex h-7 min-w-0 items-center gap-2">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line bg-panel text-[11px] font-bold text-ink">
        {src === null ? (
          initial.length > 0 ? (
            <span aria-hidden>{initial}</span>
          ) : (
            <UserIcon className="h-3.5 w-3.5 text-muted" />
          )
        ) : (
          <img
            src={src}
            alt=""
            className="h-full w-full object-cover"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              setBrokenUrl(src);
            }}
          />
        )}
      </span>
      <span
        className={`h-3 w-3 shrink-0 rounded-sm ${
          color === 'white'
            ? 'border border-slate-300 bg-slate-100'
            : 'border border-slate-500 bg-slate-700'
        }`}
        title={`${color} pieces`}
        aria-hidden
      />
      <span className="truncate text-[13px] font-semibold text-ink" title={name}>
        {name}
      </span>
      {rating !== null && <span className="shrink-0 text-xs text-muted">({rating})</span>}
      {ratingDiff !== null && (
        <span className={`shrink-0 text-[11px] font-semibold ${diffClass}`}>
          {formatRatingDiff(ratingDiff)}
        </span>
      )}
    </div>
  );
}

const OUTCOME_STYLES: Readonly<Record<GameOutcome, string>> = {
  win: 'bg-accent/25 text-accent-strong',
  loss: 'bg-danger/25 text-red-300',
  draw: 'bg-white/10 text-muted'
};
const OUTCOME_GLYPHS: Readonly<Record<GameOutcome, string>> = { win: '+', loss: '−', draw: '=' };
const OUTCOME_LABELS: Readonly<Record<GameOutcome, string>> = {
  win: 'Won',
  loss: 'Lost',
  draw: 'Draw'
};

function ResultBadge({ outcome }: Readonly<{ outcome: GameOutcome }>) {
  return (
    <span
      title={OUTCOME_LABELS[outcome]}
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-xs font-bold leading-none ${OUTCOME_STYLES[outcome]}`}
    >
      {OUTCOME_GLYPHS[outcome]}
    </span>
  );
}

/** Per-player score digits, with the linked account's result badge beside them. */
function ScoreColumn({
  result,
  badgeColor
}: Readonly<{ result: PlatformGamePreview['result']; badgeColor: Color | null }>) {
  return (
    <div className="shrink-0 space-y-1">
      {(['white', 'black'] as const).map((color) => (
        <div key={color} className="flex h-7 items-center justify-end gap-1.5">
          <span className="w-3 text-right text-[13px] font-bold tabular-nums text-ink">
            {scoreFor(result, color)}
          </span>
          <span className="flex h-5 w-5 shrink-0 items-center justify-center">
            {badgeColor === color && <ResultBadge outcome={outcomeFor(result, color)} />}
          </span>
        </div>
      ))}
    </div>
  );
}

interface ImportGameRowProps {
  readonly game: PlatformGamePreview;
  readonly selected: boolean;
  readonly favorite: boolean;
  readonly busy: boolean;
  readonly linkedUsername: string | null;
  readonly accountImageUrl: string | null;
  readonly onToggle: (id: string) => void;
  readonly onToggleFavorite: (key: string) => void;
  readonly onImport: (game: Readonly<PlatformGamePreview>) => void;
}

export function ImportGameRow({
  game,
  selected,
  favorite,
  busy,
  linkedUsername,
  accountImageUrl,
  onToggle,
  onToggleFavorite,
  onImport
}: Readonly<ImportGameRowProps>) {
  const importedGameId = game.importedGameId;
  const selectable = importedGameId === null;
  const key = favoriteKey(game.platform, game.id);
  const userColor = playerColorOf(game, linkedUsername);
  const badgeColor = resultBadgeColor(game.result, userColor);
  const avatarFor = (color: Color): string | null => {
    const platformAvatar = color === 'white' ? game.whiteAvatarUrl : game.blackAvatarUrl;
    if (platformAvatar !== null) return platformAvatar;
    return userColor === color ? accountImageUrl : null;
  };
  const matchLabel = `${game.white} vs ${game.black}`;
  const opening = game.opening ?? platformLabel(game.platform);
  const favoriteLabel = favorite ? `Remove ${matchLabel} from favorites` : `Favorite ${matchLabel}`;

  // Clicking anywhere on the panel selects the game; nested controls keep
  // their own behaviour and must not toggle the checkbox a second time.
  const handlePanelClick: MouseEventHandler<HTMLElement> = (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest('button, a, input, select, textarea, label')) {
      return;
    }
    onToggle(game.id);
  };

  return (
    // The row click mirrors the checkbox; keyboard users tab to the checkbox itself.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- pointer convenience mirroring the checkbox
    <article
      onClick={selectable ? handlePanelClick : undefined}
      className={`flex flex-col gap-3 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center sm:gap-4 ${
        selectable ? 'cursor-pointer' : ''
      } ${
        selected
          ? 'border-accent/60 bg-accent/10 ring-1 ring-accent/40'
          : 'border-line bg-panel-2/60 hover:bg-panel-2'
      } ${selectable ? '' : 'opacity-80'}`}
    >
      <button
        type="button"
        className="shrink-0 self-start rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent/70"
        aria-pressed={selected}
        aria-label={`Select board: ${matchLabel}`}
        title={importedGameId === null ? 'Select this game' : 'Already in your library'}
        disabled={importedGameId !== null}
        onClick={() => {
          onToggle(game.id);
        }}
      >
        <MiniBoard
          fen={game.fen}
          className={`w-28 sm:w-32 ${selected ? 'ring-2 ring-accent/70' : ''}`}
        />
      </button>

      <div className="flex shrink-0 items-center gap-2 sm:w-16 sm:flex-col sm:justify-center sm:gap-1">
        <StopwatchIcon className="h-6 w-6 text-accent" />
        <span className="text-xs font-semibold text-muted">{timeClassLabel(game.timeClass)}</span>
      </div>

      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="space-y-1">
            <PlayerLine
              color="white"
              name={game.white}
              rating={game.whiteRating}
              ratingDiff={game.whiteRatingDiff}
              avatarUrl={avatarFor('white')}
            />
            <PlayerLine
              color="black"
              name={game.black}
              rating={game.blackRating}
              ratingDiff={game.blackRatingDiff}
              avatarUrl={avatarFor('black')}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-white/5 px-1.5 py-0.5 font-medium text-ink/90">
              <BookIcon className="h-3 w-3 text-muted" />
              {opening}
            </span>
            <span>{game.moveCount} moves</span>
            {game.termination !== null && <span>{game.termination}</span>}
            {game.url !== null && (
              <a
                href={game.url}
                target="_blank"
                rel="noreferrer"
                className="underline-offset-2 hover:text-ink hover:underline"
              >
                View on {platformLabel(game.platform)}
              </a>
            )}
            {importedGameId !== null && <span className="chip chip-llm">In library</span>}
          </div>
        </div>
        <ScoreColumn result={game.result} badgeColor={badgeColor} />
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 sm:flex-col sm:items-end sm:gap-2 lg:flex-row lg:items-center">
        {importedGameId === null ? (
          <button
            type="button"
            className="btn btn-secondary px-3 py-1.5 text-xs"
            disabled={busy}
            title="Import this game"
            aria-label={`Import ${matchLabel}`}
            onClick={() => {
              onImport(game);
            }}
          >
            Import
          </button>
        ) : (
          <Link
            to={`/game/${importedGameId}`}
            className="btn btn-secondary px-3 py-1.5 text-xs"
            title="Open in your library"
            aria-label={`Review ${matchLabel}`}
          >
            Review
          </Link>
        )}
        <span className="whitespace-nowrap text-xs text-muted">
          {formatPlayedAt(game.playedAt)}
        </span>
        <button
          type="button"
          className={`rounded-md p-1 transition-colors ${
            favorite
              ? 'text-red-400 hover:text-red-300'
              : 'text-muted hover:bg-white/10 hover:text-ink'
          }`}
          aria-label={favoriteLabel}
          aria-pressed={favorite}
          title={favorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => {
            onToggleFavorite(key);
          }}
        >
          <HeartIcon filled={favorite} className="h-4 w-4" />
        </button>
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0"
          style={{ accentColor: 'var(--color-accent)' }}
          checked={selected}
          disabled={importedGameId !== null}
          aria-label={`Select ${matchLabel}`}
          onChange={() => {
            onToggle(game.id);
          }}
        />
      </div>
    </article>
  );
}
