import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChessPlatform,
  ImportGamesResponse,
  PlatformGameListResponse
} from '../../src/shared/protocol';
import { platformGame } from '../../test/web/fixtures.js';
import type { StoredAccount } from '../src/lib/account';
import { ImportGamesDialog } from '../src/components/ImportGamesDialog';
import { formatPlayedAt, readFavoriteGames } from '../src/lib/importGames';

const CANDIDATE = platformGame();

const ACCOUNT: StoredAccount = {
  id: 'alice-1',
  username: 'alice',
  name: 'Alice',
  imageUrl: null,
  links: [
    {
      platform: 'lichess',
      username: 'DrNykterstein',
      rating: 3263,
      ratingType: 'bullet',
      avatarUrl: null,
      linkedAt: 1,
      updatedAt: 1
    }
  ]
};

const mocks = vi.hoisted(() => ({
  list: vi.fn<
    (id: string, platform: ChessPlatform, count: number) => Promise<PlatformGameListResponse>
  >(),
  importGames:
    vi.fn<
      (
        id: string,
        platform: ChessPlatform,
        count?: number,
        games?: readonly string[]
      ) => Promise<ImportGamesResponse>
    >()
}));

vi.mock('../src/lib/api', () => ({
  api: { listPlatformGames: mocks.list, importGames: mocks.importGames }
}));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.list.mockResolvedValue({
    platform: 'lichess',
    username: 'DrNykterstein',
    games: [CANDIDATE]
  });
  mocks.importGames.mockResolvedValue({
    platform: 'lichess',
    imported: 1,
    skipped: 0,
    gameIds: ['local-1']
  });
});

describe('the import games menu', { tags: ['component'] }, () => {
  it('previews a candidate and imports the selected game', async () => {
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );

    await waitFor(() => {
      expect(mocks.list).toHaveBeenCalledWith('alice-1', 'lichess', 10);
    });
    expect(screen.getByText('DrNykterstein')).toBeTruthy();
    expect(screen.getByText('(3195)')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Select Alice vs DrNykterstein' })).toBeTruthy();

    // The board preview is itself the selection control.
    fireEvent.click(screen.getByRole('button', { name: 'Select board: Alice vs DrNykterstein' }));
    fireEvent.click(screen.getByRole('button', { name: /Import selected \(1\)/u }));

    await waitFor(() => {
      expect(mocks.importGames).toHaveBeenCalledWith('alice-1', 'lichess', 10, ['remote-1']);
    });
  });

  it('filters candidates with the search bar and can import all shown', async () => {
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await waitFor(() => {
      expect(mocks.list).toHaveBeenCalled();
    });

    fireEvent.change(screen.getByLabelText('Search platform games'), {
      target: { value: 'nobody' }
    });
    expect(screen.getByText('No games match that search.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search platform games'), {
      target: { value: 'Alice' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Import all shown/u }));

    await waitFor(() => {
      expect(mocks.importGames).toHaveBeenCalledWith('alice-1', 'lichess', 10, ['remote-1']);
    });
  });

  it('marks an already-imported candidate as being in the library', async () => {
    mocks.list.mockResolvedValue({
      platform: 'lichess',
      username: 'DrNykterstein',
      games: [{ ...CANDIDATE, importedGameId: 'local-1' }]
    });
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );

    expect(
      (await screen.findByRole('link', { name: 'Review Alice vs DrNykterstein' })).getAttribute(
        'href'
      )
    ).toBe('/game/local-1');
    expect(screen.getByText('In library')).toBeTruthy();
    expect(
      screen
        .getByRole('checkbox', { name: 'Select Alice vs DrNykterstein' })
        .hasAttribute('disabled')
    ).toBe(true);
    expect(
      screen
        .getByRole('button', { name: 'Select board: Alice vs DrNykterstein' })
        .hasAttribute('disabled')
    ).toBe(true);
  });

  it('lays out a candidate like the archive list: clock, players, opening, score, and date', async () => {
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );

    expect(await screen.findByText('Blitz')).toBeTruthy();
    // DrNykterstein is the linked account and won as Black (result 0-1).
    expect(screen.getByTitle('Won')).toBeTruthy();
    expect(screen.getByText('(2300)')).toBeTruthy();
    expect(screen.getByText('(3195)')).toBeTruthy();
    expect(screen.getByText('+8')).toBeTruthy();
    expect(screen.getByText('-8')).toBeTruthy();
    expect(screen.getByText("King's Pawn Game")).toBeTruthy();
    expect(screen.getByText('4 moves')).toBeTruthy();
    expect(screen.getByText('Resignation')).toBeTruthy();
    expect(screen.getByText(formatPlayedAt(CANDIDATE.playedAt))).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View on Lichess' }).getAttribute('href')).toBe(
      'https://lichess.org/remote-1'
    );

    const card = screen.getByRole('article');
    expect(within(card).getByText('0')).toBeTruthy();
    expect(within(card).getByText('1')).toBeTruthy();
  });

  it('sorts and filters the list with counts in the filter menu', async () => {
    const older = platformGame({
      id: 'older',
      white: 'Bob',
      black: 'Carol',
      playedAt: 1_767_200_000_000,
      importedGameId: 'local-2'
    });
    const newer = platformGame({
      id: 'newer',
      white: 'Dana',
      black: 'DrNykterstein',
      playedAt: 1_767_400_000_000
    });
    mocks.list.mockResolvedValue({
      platform: 'lichess',
      username: 'DrNykterstein',
      games: [older, newer]
    });
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('Dana');

    let cards = screen.getAllByRole('article');
    expect(cards[0]?.textContent).toContain('Dana');
    expect(cards[1]?.textContent).toContain('Bob');

    const filter = screen.getByLabelText('Filter games');
    expect(within(filter).getByRole('option', { name: 'All Games (2)' })).toBeTruthy();
    expect(within(filter).getByRole('option', { name: 'Not imported (1)' })).toBeTruthy();
    expect(within(filter).getByRole('option', { name: 'In library (1)' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Sort games'), { target: { value: 'oldest' } });
    cards = screen.getAllByRole('article');
    expect(cards[0]?.textContent).toContain('Bob');

    fireEvent.change(filter, { target: { value: 'imported' } });
    cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(1);
    expect(cards[0]?.textContent).toContain('Bob');

    fireEvent.change(filter, { target: { value: 'available' } });
    cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(1);
    expect(cards[0]?.textContent).toContain('Dana');

    fireEvent.change(filter, { target: { value: 'favorites' } });
    expect(screen.getByText('No games match that filter.')).toBeTruthy();
  });

  it('favorites a game, remembers it, and filters by favorites', async () => {
    const view = render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('DrNykterstein');

    fireEvent.click(screen.getByRole('button', { name: 'Favorite Alice vs DrNykterstein' }));
    expect(
      screen.getByRole('button', { name: 'Remove Alice vs DrNykterstein from favorites' })
    ).toBeTruthy();
    expect([...readFavoriteGames()]).toEqual(['lichess:remote-1']);

    fireEvent.change(screen.getByLabelText('Filter games'), { target: { value: 'favorites' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);

    // Unfavoriting while filtered to favorites removes the row.
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Alice vs DrNykterstein from favorites' })
    );
    expect(screen.getByText('No games match that filter.')).toBeTruthy();

    // A fresh mount reads the saved favorites back from storage.
    fireEvent.change(screen.getByLabelText('Filter games'), { target: { value: 'all' } });
    fireEvent.click(screen.getByRole('button', { name: 'Favorite Alice vs DrNykterstein' }));
    view.unmount();
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('DrNykterstein');
    expect(
      screen.getByRole('button', { name: 'Remove Alice vs DrNykterstein from favorites' })
    ).toBeTruthy();
  });

  it('selects every importable game shown and imports the selection', async () => {
    const newer = platformGame({ id: 'remote-1', playedAt: 2_000 });
    const older = platformGame({
      id: 'remote-2',
      white: 'Bob',
      black: 'Carol',
      playedAt: 1_000
    });
    mocks.list.mockResolvedValue({
      platform: 'lichess',
      username: 'DrNykterstein',
      games: [newer, older]
    });
    mocks.importGames.mockResolvedValue({
      platform: 'lichess',
      imported: 2,
      skipped: 0,
      gameIds: ['local-a', 'local-b']
    });
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('Bob');

    const selectAll = screen.getByRole('checkbox', { name: 'Select all shown games' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Alice vs DrNykterstein' }));
    expect(screen.getByText('2 importable · 1 selected')).toBeTruthy();
    expect((selectAll as HTMLInputElement).indeterminate).toBe(true);

    fireEvent.click(selectAll);
    expect(screen.getByText('2 importable · 2 selected')).toBeTruthy();
    expect((selectAll as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Import selected (2)' }));
    await waitFor(() => {
      expect(mocks.importGames).toHaveBeenCalledWith('alice-1', 'lichess', 10, [
        'remote-1',
        'remote-2'
      ]);
    });
  });

  it('imports a single game from its row action', async () => {
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('DrNykterstein');

    fireEvent.click(screen.getByRole('button', { name: 'Import Alice vs DrNykterstein' }));
    await waitFor(() => {
      expect(mocks.importGames).toHaveBeenCalledWith('alice-1', 'lichess', 10, ['remote-1']);
    });
    expect(
      await screen.findByText(/Imported 1 Lichess game from Alice vs DrNykterstein/u)
    ).toBeTruthy();
  });

  it('selects a game when its panel is clicked and checks its checkbox', async () => {
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('DrNykterstein');

    const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Select Alice vs DrNykterstein'
    });
    expect(checkbox.checked).toBe(false);

    fireEvent.click(screen.getByText('DrNykterstein'));
    expect(checkbox.checked).toBe(true);
    expect(screen.getByText('1 importable · 1 selected')).toBeTruthy();
    expect(screen.getByRole('article').className).toContain('ring-accent');

    // Clicking the panel again clears the selection.
    fireEvent.click(screen.getByRole('article'));
    expect(checkbox.checked).toBe(false);

    // The checkbox itself still toggles exactly once.
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(screen.getByText('1 importable · 1 selected')).toBeTruthy();
  });

  it('does not select the panel when its favorite or board controls are clicked', async () => {
    render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('DrNykterstein');

    const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Select Alice vs DrNykterstein'
    });
    fireEvent.click(screen.getByRole('button', { name: 'Favorite Alice vs DrNykterstein' }));
    expect(checkbox.checked).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Select board: Alice vs DrNykterstein' }));
    expect(checkbox.checked).toBe(true);
  });

  it('renders player avatars from the platform and falls back when one fails to load', async () => {
    const game = platformGame({
      whiteAvatarUrl: 'https://example.test/alice.png',
      blackAvatarUrl: 'https://example.test/drn.png'
    });
    mocks.list.mockResolvedValue({
      platform: 'lichess',
      username: 'DrNykterstein',
      games: [game]
    });
    const { container } = render(
      <ImportGamesDialog open account={ACCOUNT} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('DrNykterstein');

    const white = container.querySelector<HTMLImageElement>(
      'img[src="https://example.test/alice.png"]'
    );
    const black = container.querySelector<HTMLImageElement>(
      'img[src="https://example.test/drn.png"]'
    );
    expect(white).not.toBeNull();
    expect(black).not.toBeNull();

    // A broken picture falls back to the initial tile.
    fireEvent.error(white!);
    expect(container.querySelector('img[src="https://example.test/alice.png"]')).toBeNull();
  });

  it('shows the linked account picture when the platform has no avatar', async () => {
    const account: StoredAccount = { ...ACCOUNT, imageUrl: 'https://example.test/me.png' };
    const { container } = render(
      <ImportGamesDialog open account={account} onClose={() => {}} onOpenAccount={() => {}} />
    );
    await screen.findByText('DrNykterstein');

    // Only the linked account's own seat uses the account picture.
    expect(container.querySelectorAll('img[src="https://example.test/me.png"]')).toHaveLength(1);
  });
});
