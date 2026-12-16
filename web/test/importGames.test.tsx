import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChessPlatform,
  ImportGamesResponse,
  PlatformGameListResponse,
  PlatformGamePreview
} from '../../src/shared/protocol';
import type { StoredAccount } from '../src/lib/account';
import { ImportGamesDialog } from '../src/components/ImportGamesDialog';

const CANDIDATE: PlatformGamePreview = {
  id: 'remote-1',
  platform: 'lichess',
  white: 'Alice',
  black: 'DrNykterstein',
  whiteRating: 2300,
  blackRating: 3195,
  result: '0-1',
  playedAt: 1_767_355_200_000,
  timeClass: 'blitz',
  url: 'https://lichess.org/remote-1',
  fen: 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4',
  importedGameId: null
};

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
  list: vi.fn<(id: string, platform: ChessPlatform, count: number) => Promise<PlatformGameListResponse>>(),
  importGames: vi.fn<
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
      <ImportGamesDialog
        open
        account={ACCOUNT}
        onClose={() => {}}
        onOpenAccount={() => {}}
      />
    );

    await waitFor(() => {
      expect(mocks.list).toHaveBeenCalledWith('alice-1', 'lichess', 10);
    });
    expect(screen.getByText('DrNykterstein')).toBeTruthy();
    expect(screen.getByText('3195')).toBeTruthy();
    expect(
      screen.getByRole('checkbox', { name: 'Select Alice vs DrNykterstein' })
    ).toBeTruthy();

    // The board preview is itself the selection control.
    fireEvent.click(
      screen.getByRole('button', { name: 'Select board: Alice vs DrNykterstein' })
    );
    fireEvent.click(screen.getByRole('button', { name: /Import selected \(1\)/u }));

    await waitFor(() => {
      expect(mocks.importGames).toHaveBeenCalledWith('alice-1', 'lichess', 10, ['remote-1']);
    });
  });

  it('filters candidates with the search bar and can import all shown', async () => {
    render(
      <ImportGamesDialog
        open
        account={ACCOUNT}
        onClose={() => {}}
        onOpenAccount={() => {}}
      />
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
      <ImportGamesDialog
        open
        account={ACCOUNT}
        onClose={() => {}}
        onOpenAccount={() => {}}
      />
    );

    expect(
      (await screen.findByRole('link', { name: 'In library' })).getAttribute('href')
    ).toBe('/game/local-1');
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
});
