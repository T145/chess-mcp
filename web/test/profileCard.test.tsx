import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ProfileCard } from '../src/components/ProfileCard';
import type { StoredAccount } from '../src/lib/account';

function account(links: StoredAccount['links']): StoredAccount {
  return { id: 'alice-1', username: 'alice', name: 'Alice', imageUrl: null, links };
}

describe('the sidebar account card', { tags: ['component'] }, () => {
  it('shows the strongest linked rating beside the username', () => {
    render(
      <ProfileCard
        account={account([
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
        ])}
        compact={false}
        busy={false}
        onOpen={() => {}}
        onSignOut={() => {}}
      />
    );

    expect(screen.getByText('· 3450')).toBeTruthy();
    expect(screen.getByTitle('3450 blitz on Chess.com')).toBeTruthy();
  });

  it('omits the rating when no linked account is rated', () => {
    render(
      <ProfileCard
        account={account([
          {
            platform: 'lichess',
            username: 'DrNykterstein',
            rating: null,
            ratingType: null,
            avatarUrl: null,
            linkedAt: 1,
            updatedAt: 1
          }
        ])}
        compact={false}
        busy={false}
        onOpen={() => {}}
        onSignOut={() => {}}
      />
    );

    expect(screen.queryByText(/· /u)).toBeNull();
  });
});
