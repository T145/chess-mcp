import type {
  OverviewColorRecord,
  OverviewOpening,
  OverviewRating,
  OverviewResult,
  OverviewTermination,
  OverviewTotals,
  PlayerOverview,
  PlayerStyle
} from '../shared/overview.js';
import type { ChessPlatform, Color, PlatformGamePreview } from '../shared/protocol.js';

/** Platform profile fields the overview needs beyond the recent games. */
export interface PlatformProfileStats {
  readonly name: string | null;
  readonly avatarUrl: string | null;
  readonly joinedAt: number | null;
  readonly ratings: readonly OverviewRating[];
}

/** The analytics behind the overview, separated so they can be tested directly. */
export interface GameAnalytics {
  readonly totals: OverviewTotals;
  readonly winPct: number;
  readonly recentForm: readonly OverviewResult[];
  readonly openings: readonly OverviewOpening[];
  readonly resultByColor: Readonly<Record<Color, OverviewColorRecord>>;
  readonly averageGameLength: number | null;
  readonly terminations: readonly OverviewTermination[];
  readonly style: PlayerStyle;
}

type PlayerGame = PlatformGamePreview & { readonly playerColor: Color };

const RECENT_FORM_SIZE = 10;
const TOP_OPENINGS = 5;
const TOP_TERMINATIONS = 5;
const SHORT_GAME_MOVES = 30;
const LONG_GAME_MOVES = 50;

function samePlayer(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/** Games where the linked username played, tagged with the colour they held. */
function gamesForPlayer(
  games: readonly PlatformGamePreview[],
  username: string
): readonly PlayerGame[] {
  const mine: PlayerGame[] = [];
  for (const game of games) {
    const playerColor: Color | null = samePlayer(game.white, username)
      ? 'white'
      : samePlayer(game.black, username)
        ? 'black'
        : null;
    if (playerColor !== null) mine.push({ ...game, playerColor });
  }
  return mine;
}

function outcomeFor(game: Readonly<PlayerGame>): OverviewResult {
  if (game.result === '1/2-1/2') return 'D';
  const whiteWon = game.result === '1-0';
  const playerWon =
    (whiteWon && game.playerColor === 'white') || (!whiteWon && game.playerColor === 'black');
  return playerWon ? 'W' : 'L';
}

function tally(outcomes: readonly OverviewResult[]): OverviewTotals {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  for (const outcome of outcomes) {
    if (outcome === 'W') wins += 1;
    else if (outcome === 'D') draws += 1;
    else losses += 1;
  }
  return { games: outcomes.length, wins, draws, losses };
}

function winPctFor(record: Readonly<OverviewTotals>): number {
  return record.games === 0 ? 0 : Math.round((record.wins / record.games) * 100);
}

function rankOpenings(games: readonly PlayerGame[]): readonly OverviewOpening[] {
  const grouped = new Map<string, { count: number; wins: number }>();
  for (const game of games) {
    const name = game.opening?.trim() ?? '';
    if (name.length === 0) continue;
    const entry = grouped.get(name) ?? { count: 0, wins: 0 };
    entry.count += 1;
    if (outcomeFor(game) === 'W') entry.wins += 1;
    grouped.set(name, entry);
  }
  return [...grouped.entries()]
    .map(([name, entry]) => ({
      name,
      count: entry.count,
      winPct: Math.round((entry.wins / entry.count) * 100)
    }))
    .toSorted((left, right) => right.count - left.count || left.name.localeCompare(right.name))
    .slice(0, TOP_OPENINGS);
}

function rankTerminations(games: readonly PlayerGame[]): readonly OverviewTermination[] {
  const counts = new Map<string, number>();
  for (const game of games) {
    const trimmed = game.termination?.trim() ?? '';
    const label = trimmed.length > 0 ? trimmed : 'Unknown';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .toSorted((left, right) => right.count - left.count || left.label.localeCompare(right.label))
    .slice(0, TOP_TERMINATIONS);
}

function averageLength(games: readonly PlayerGame[]): number | null {
  const lengths = games.map((game) => game.moveCount).filter((count) => count > 0);
  if (lengths.length === 0) return null;
  const total = lengths.reduce((sum, count) => sum + count, 0);
  return Math.round(total / lengths.length);
}

interface StyleInput {
  readonly totals: OverviewTotals;
  readonly winPct: number;
  readonly averageGameLength: number | null;
  readonly topOpening: OverviewOpening | null;
  readonly openingCount: number;
  readonly resultByColor: Readonly<Record<Color, OverviewColorRecord>>;
}

/** Turn the numbers into a short, readable style profile ("who they play like"). */
export function deriveStyle(input: Readonly<StyleInput>): PlayerStyle {
  if (input.totals.games === 0) {
    return {
      label: 'Newcomer',
      tags: ['no finished games'],
      description:
        'Not enough finished games to describe a style yet. Play a few games on the platform and refresh.'
    };
  }

  const drawRate = input.totals.draws / input.totals.games;
  const decisiveRate = (input.totals.wins + input.totals.losses) / input.totals.games;
  const average = input.averageGameLength;
  const short = average !== null && average < SHORT_GAME_MOVES;
  const long = average !== null && average >= LONG_GAME_MOVES;
  const topShare = input.topOpening ? input.topOpening.count / input.totals.games : 0;
  const specialist = input.topOpening !== null && input.topOpening.count >= 2 && topShare >= 0.6;
  const varied = input.openingCount >= 5;

  const white = input.resultByColor.white;
  const black = input.resultByColor.black;
  const colorLean = white.games >= 3 && black.games >= 3 ? white.winPct - black.winPct : 0;

  const tags: string[] = [];
  if (short) tags.push('short games');
  if (long) tags.push('long games');
  if (drawRate >= 0.3) tags.push('drawish');
  if (decisiveRate >= 0.8) tags.push('decisive games');
  if (specialist) tags.push('narrow repertoire');
  if (varied && !specialist) tags.push('varied openings');
  if (colorLean >= 20) tags.push('stronger with White');
  if (colorLean <= -20) tags.push('stronger with Black');
  if (tags.length === 0) tags.push('balanced');

  let label: string;
  if (short && decisiveRate >= 0.7) label = 'Tactical attacker';
  else if (long && drawRate >= 0.3) label = 'Positional grinder';
  else if (long) label = 'Patient strategist';
  else if (short) label = 'Fast and tactical';
  else if (drawRate >= 0.35) label = 'Solid defender';
  else if (specialist) label = 'Opening specialist';
  else if (varied) label = 'Versatile all-rounder';
  else label = 'Balanced club player';

  const tempo = short
    ? 'plays short, tactical games'
    : long
      ? 'grinds out long games'
      : 'plays games of medium length';
  const results =
    drawRate >= 0.3
      ? `wins ${input.winPct}% of recent games with a high draw rate`
      : `wins ${input.winPct}% of recent games`;
  const opening = input.topOpening
    ? `most often reaches the ${input.topOpening.name}`
    : 'mixes up the openings';
  const description = `${tempo.charAt(0).toUpperCase()}${tempo.slice(1)}, ${results}, and ${opening}.`;

  return { label, tags, description };
}

/** Summarise a player's recent finished games: record, form, openings, and style. */
export function analyzeGames(
  games: readonly PlatformGamePreview[],
  username: string
): GameAnalytics {
  const mine = gamesForPlayer(games, username);
  const ordered = mine.toSorted((left, right) => (right.playedAt ?? 0) - (left.playedAt ?? 0));
  const outcomes = ordered.map((game) => outcomeFor(game));
  const totals = tally(outcomes);

  const whiteOutcomes = ordered
    .filter((game) => game.playerColor === 'white')
    .map((game) => outcomeFor(game));
  const blackOutcomes = ordered
    .filter((game) => game.playerColor === 'black')
    .map((game) => outcomeFor(game));
  const whiteTotals = tally(whiteOutcomes);
  const blackTotals = tally(blackOutcomes);
  const resultByColor: Record<Color, OverviewColorRecord> = {
    white: { ...whiteTotals, winPct: winPctFor(whiteTotals) },
    black: { ...blackTotals, winPct: winPctFor(blackTotals) }
  };

  const openings = rankOpenings(ordered);
  const averageGameLength = averageLength(ordered);
  const openingCount = new Set(
    ordered.map((game) => game.opening?.trim() ?? '').filter((name) => name.length > 0)
  ).size;

  const style = deriveStyle({
    totals,
    winPct: winPctFor(totals),
    averageGameLength,
    topOpening: openings[0] ?? null,
    openingCount,
    resultByColor
  });

  return {
    totals,
    winPct: winPctFor(totals),
    recentForm: outcomes.slice(0, RECENT_FORM_SIZE),
    openings,
    resultByColor,
    averageGameLength,
    terminations: rankTerminations(ordered),
    style
  };
}

export interface BuildOverviewInput {
  readonly profileId: string;
  readonly platform: ChessPlatform;
  readonly username: string;
  readonly profile: Readonly<PlatformProfileStats>;
  readonly games: readonly PlatformGamePreview[];
  readonly now: number;
}

/** Assemble the complete overview from platform stats and recent games. */
export function buildPlayerOverview(input: Readonly<BuildOverviewInput>): PlayerOverview {
  const analytics = analyzeGames(input.games, input.username);
  return {
    profileId: input.profileId,
    platform: input.platform,
    username: input.username,
    name: input.profile.name,
    avatarUrl: input.profile.avatarUrl,
    joinedAt: input.profile.joinedAt,
    ratings: input.profile.ratings,
    totals: analytics.totals,
    winPct: analytics.winPct,
    recentForm: analytics.recentForm,
    openings: analytics.openings,
    style: analytics.style,
    resultByColor: analytics.resultByColor,
    averageGameLength: analytics.averageGameLength,
    terminations: analytics.terminations,
    generatedAt: input.now
  };
}
