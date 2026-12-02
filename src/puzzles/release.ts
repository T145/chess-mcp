/**
 * The Lichess puzzle export (CC0). Unlike the opening TSVs this file is
 * replaced daily and is hundreds of megabytes, so the installer streams it to
 * disk and records the digest it actually received in `install.json` instead of
 * pinning a digest that would go stale overnight.
 */
export interface PuzzleRelease {
  readonly name: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly sourceUrl: string;
  readonly url: string;
  /** On-disk filename inside the release directory. */
  readonly file: string;
  /** Refuse obviously truncated downloads (an HTML error page is tiny). */
  readonly minBytes: number;
}

export const LICHESS_PUZZLE_RELEASE: PuzzleRelease = {
  name: 'Lichess puzzles',
  license: 'CC0-1.0',
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  sourceUrl: 'https://database.lichess.org/#puzzles',
  url: 'https://database.lichess.org/lichess_db_puzzle.csv.zst',
  file: 'lichess_db_puzzle.csv.zst',
  minBytes: 100_000_000
};
