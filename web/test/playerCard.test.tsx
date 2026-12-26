import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ProfileLink } from '../../src/shared/protocol';
import { publicGame, seat } from '../../test/web/fixtures.js';
import { PlayerCard } from '../src/components/PlayerCard';

// The theme catalogs auto-load through the API module when imported; an empty
// stub keeps this card test from issuing fetches that teardown would abort.
vi.mock('../src/lib/api', () => ({ api: {} }));

// The avatar's <img> would be fetched by the simulated DOM and aborted at
// teardown; this stub keeps the assertion on the data the card passes it.
vi.mock('../src/components/ProfileAvatar', () => ({
  ProfileAvatar: ({ name, imageUrl }: Readonly<{ name: string; imageUrl?: string | null }>) => (
    <span data-testid="profile-avatar" data-src={imageUrl ?? ''}>
      {name}
    </span>
  )
}));

const AVATAR = 'https://example.com/me.png';

const LINKS: readonly ProfileLink[] = [
  {
    platform: 'lichess',
    username: 'DrNykterstein',
    rating: 3263,
    ratingType: 'bullet',
    avatarUrl: null,
    linkedAt: 1,
    updatedAt: 1
  },
  {
    platform: 'chesscom',
    username: 'Hikaru',
    rating: 3450,
    ratingType: 'blitz',
    avatarUrl: null,
    linkedAt: 2,
    updatedAt: 2
  }
];

function card(
  profile: Readonly<{ imageUrl: string | null; links?: readonly ProfileLink[] }> | null
) {
  return (
    <PlayerCard
      color="white"
      game={publicGame()}
      profile={profile}
      captured={[]}
      advantage={0}
      clockMs={null}
      clockCategory={null}
      clockActive={false}
      isActive={false}
      isYou={false}
    />
  );
}

describe('the game player card', { tags: ['component'] }, () => {
  it('shows the profile picture and strongest linked ELO in place of the colour label', () => {
    render(card({ imageUrl: AVATAR, links: LINKS }));

    expect(screen.getByTestId('profile-avatar').dataset.src).toBe(AVATAR);
    expect(screen.getByText('3450')).toBeTruthy();
    expect(screen.getByTitle('3450 blitz on Chess.com')).toBeTruthy();
    expect(screen.queryByText('white')).toBeNull();
  });

  it('shows a bot seat rating in place of the colour label', () => {
    render(
      <PlayerCard
        color="white"
        game={publicGame({
          seats: {
            white: {
              kind: 'bot',
              name: 'Maia-3 1600',
              bot: { presetId: 'maia-3', rating: 1600 }
            }
          }
        })}
        profile={null}
        captured={[]}
        advantage={0}
        clockMs={null}
        clockCategory={null}
        clockActive={false}
        isActive={false}
        isYou={false}
      />
    );

    expect(screen.getByText('1600')).toBeTruthy();
    expect(screen.getByTitle('1600 bot rating')).toBeTruthy();
    expect(screen.queryByText('white')).toBeNull();
  });

  it('falls back to the colour label for an unrated seat', () => {
    render(card(null));

    expect(screen.getByText('white')).toBeTruthy();
    expect(screen.queryByText('3450')).toBeNull();
  });

  it('shows the imported game rating in place of the colour label', () => {
    render(
      <PlayerCard
        color="black"
        game={publicGame({ seats: { black: seat('human', 'Bob', 1610) } })}
        profile={null}
        captured={[]}
        advantage={0}
        clockMs={null}
        clockCategory={null}
        clockActive={false}
        isActive={false}
        isYou={false}
      />
    );

    expect(screen.getByText('1610')).toBeTruthy();
    expect(screen.getByTitle('1610 rating from the imported game')).toBeTruthy();
    expect(screen.queryByText('black')).toBeNull();
  });
});
