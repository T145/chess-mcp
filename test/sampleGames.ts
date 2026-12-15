/**
 * The games the most-Brilliant-move survey (https://www.youtube.com/watch?v=IGqTGLFjFnk)
 * showcases, used as the reference set for the "Ingenious" label.
 *
 * The survey replayed every evaluated game in the Lichess archive, kept the moves
 * its brilliant-move detector accepted, and ranked them by how much material the
 * sacrifice gives up and how many ways the opponent can take it. The video walks
 * through the moves that came out on top. Each entry here is one of those games,
 * with the moves up to and including the celebrated sacrifice, so a test can
 * rebuild the exact position and check the label. Every game is public, so the
 * same position can be inspected at `https://lichess.org/<id>`.
 */
export interface SampleGame {
  /** Lichess game id; the game is public at `https://lichess.org/<id>`. */
  readonly id: string;
  /** How the video refers to the celebrated move. */
  readonly move: string;
  /** 1-based ply of that move (the last entry of {@link SampleGame.moves}). */
  readonly ply: number;
  /**
   * Evaluation the fake engine reports for the move and its reply, in centipawns
   * from White's point of view: the Lichess review figure where the game carries
   * one, kept short of the "already completely winning" ceiling that brilliant
   * moves have to stay under.
   */
  readonly cpWhite: number;
  /** SAN of every ply up to and including the celebrated move. */
  readonly moves: readonly string[];
}

/**
 * The colour that played a sample game's celebrated move. `ply` is 1-based, so
 * an odd ply is White's: the fixture does not repeat what its own data says.
 */
export function moverOf(game: Readonly<SampleGame>): 'white' | 'black' {
  return game.ply % 2 === 1 ? 'white' : 'black';
}

/**
 * `as const` keeps the celebrated ply addressable as a tuple entry, so a test
 * can name one game without an undefined check.
 */
export const SAMPLE_GAMES = [
  {
    id: 'fdqudly3',
    move: 'the Nf5 sacrifice',
    ply: 55,
    cpWhite: 450,
    moves: [
      'e4', 'Nc6', 'd4', 'd5', 'e5', 'Bf5', 'a3', 'f6',
      'Nf3', 'fxe5', 'Nxe5', 'Nxe5', 'dxe5', 'e6', 'Bd3', 'Bxd3',
      'Qxd3', 'c5', 'Qh3', 'Qd7', 'Nc3', 'Ne7', 'O-O', 'Nf5',
      'Bg5', 'Be7', 'Bxe7', 'Qxe7', 'Nxd5', 'Qf7', 'Ne3', 'Nd4',
      'f4', 'O-O', 'g3', 'b6', 'Qg2', 'Rad8', 'Rad1', 'Qg6',
      'Rd3', 'Rd7', 'Rfd1', 'Rfd8', 'Nc4', 'Rd5', 'Nd6', 'Qg4',
      'Kh1', 'Nf5', 'Rxd5', 'Ne3', 'h3', 'Qg6', 'Nf5',
    ]
  },
  {
    id: 'EwVfHAMD',
    move: 'the g3 sacrifice',
    ply: 43,
    cpWhite: 330,
    moves: [
      'Nc3', 'd5', 'b3', 'Nf6', 'Bb2', 'd4', 'Nb1', 'e5',
      'e3', 'c5', 'Na3', 'Nc6', 'Bb5', 'Qd5', 'Nf3', 'Bd6',
      'Nc4', 'Bc7', 'exd4', 'exd4', 'Qe2+', 'Be6', 'O-O', 'O-O-O',
      'Bxc6', 'Qxc6', 'Nce5', 'Qd6', 'c3', 'Bg4', 'cxd4', 'Rhe8',
      'Qc4', 'Ne4', 'Nxg4', 'h5', 'Nge5', 'f6', 'Nf7', 'Qf4',
      'Nxd8', 'Nxd2', 'g3',
    ]
  },
  {
    id: 'jbTCWYmG',
    move: 'the Qc1 sacrifice',
    ply: 62,
    cpWhite: -180,
    moves: [
      'd4', 'c6', 'Nf3', 'd5', 'e3', 'Nf6', 'Bd3', 'Bg4',
      'Nbd2', 'e6', 'a3', 'c5', 'b3', 'Nc6', 'Bb2', 'cxd4',
      'exd4', 'Bd6', 'c4', 'O-O', 'Qc2', 'Qc7', 'O-O', 'a6',
      'Rfe1', 'g6', 'Ne5', 'Bf5', 'Rac1', 'Bxd3', 'Qxd3', 'Rac8',
      'Ndf3', 'Rfe8', 'Ng5', 'Re7', 'Qf3', 'Kg7', 'c5', 'Bxe5',
      'dxe5', 'Ng8', 'Qh3', 'h6', 'Nf3', 'Rd7', 'Re3', 'Rcd8',
      'Nh4', 'd4', 'Rg3', 'Nxe5', 'f3', 'd3', 'Re1', 'd2',
      'Rd1', 'Rd3', 'f4', 'Qxc5+', 'Kh1', 'Qc1',
    ]
  },
  {
    id: 'rKvRe1BT',
    move: 'the Rc1 sacrifice',
    ply: 49,
    cpWhite: 180,
    moves: [
      'e4', 'c5', 'Nc3', 'd6', 'g3', 'g6', 'Bg2', 'Bg7',
      'd3', 'e6', 'f4', 'Nc6', 'Nf3', 'Nge7', 'O-O', 'O-O',
      'Be3', 'a6', 'Qd2', 'b5', 'a3', 'Bb7', 'Bf2', 'b4',
      'axb4', 'cxb4', 'Na4', 'a5', 'c3', 'bxc3', 'Nxc3', 'Ba6',
      'Rfb1', 'Nb4', 'Ne1', 'Rb8', 'Bf1', 'f5', 'Nf3', 'fxe4',
      'Ng5', 'Nxd3', 'Nxe6', 'Qc8', 'Nxf8', 'Rxb2', 'Rxb2', 'Bxc3',
      'Rc1',
    ]
  },
  {
    id: 'HbqvW63j',
    move: 'the Qxc5 sacrifice',
    ply: 60,
    cpWhite: -500,
    moves: [
      'e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5', 'c5',
      'Bd2', 'Ne7', 'Nb5', 'Bxd2+', 'Qxd2', 'O-O', 'f4', 'Nbc6',
      'Nf3', 'Qb6', 'dxc5', 'Qxc5', 'Nbd4', 'Nxd4', 'Nxd4', 'Bd7',
      'c3', 'Rac8', 'Bd3', 'h6', 'O-O', 'b5', 'a3', 'a5',
      'Kh1', 'Kh8', 'Nf3', 'Rb8', 'b4', 'axb4', 'axb4', 'Qc7',
      'Nd4', 'Rfc8', 'Rfc1', 'Ra8', 'Rxa8', 'Rxa8', 'Nb3', 'Ra3',
      'Nc5', 'Bc6', 'Qb2', 'Qa7', 'Qf2', 'Ra2', 'Qh4', 'd4',
      'cxd4', 'Rxg2', 'Be4', 'Qxc5',
    ]
  }
] as const satisfies readonly SampleGame[];
