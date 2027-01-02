/**
 * The pure half of the training plan: turn a player overview, local review
 * counts, and puzzle stats into focus areas, a weekly routine, and milestones.
 * Nothing here touches the network or storage, so every rule is tested directly.
 */
import { PLATFORM_LABELS } from '../shared/platforms.js';
import type { PlayerOverview } from '../shared/overview.js';
import type { Color, ReviewSummary } from '../shared/protocol.js';
import type {
  TrainingActivity,
  TrainingDay,
  TrainingFocus,
  TrainingMilestone,
  TrainingPlan,
  TrainingPriority
} from '../shared/training.js';

export interface ReviewSample {
  readonly color: Color;
  readonly review: Readonly<ReviewSummary>;
}

/** Aggregated review labels for the player across their reviewed games. */
export interface ReviewInsights {
  readonly reviewedGames: number;
  readonly blunders: number;
  readonly misses: number;
  readonly mistakes: number;
  readonly inaccuracies: number;
  readonly averageAccuracy: number | null;
}

/** The puzzle side of the training picture; every field is optional data. */
export interface PuzzleInsights {
  readonly rating: number | null;
  readonly games: number;
  readonly solved: number;
  readonly attempted: number;
  readonly streak: number;
}

export interface PlanInputs {
  readonly overview: Readonly<PlayerOverview>;
  readonly reviews: Readonly<ReviewInsights>;
  readonly puzzles: Readonly<PuzzleInsights>;
  readonly now: number;
}

export const EMPTY_REVIEW_INSIGHTS: ReviewInsights = {
  reviewedGames: 0,
  blunders: 0,
  misses: 0,
  mistakes: 0,
  inaccuracies: 0,
  averageAccuracy: null
};

export const EMPTY_PUZZLE_INSIGHTS: PuzzleInsights = {
  rating: null,
  games: 0,
  solved: 0,
  attempted: 0,
  streak: 0
};

const PRIORITY_ORDER: Readonly<Record<TrainingPriority, number>> = {
  high: 0,
  medium: 1,
  low: 2
};

const TACTIC_BLUNDER_LOAD = 4;
const TACTIC_BLUNDERS_PER_GAME = 1.5;
const TACTIC_HIGH_BLUNDER_LOAD = 6;
const PUZZLE_GAP_MEDIUM = 150;
const PUZZLE_GAP_HIGH = 250;
const PUZZLE_MIN_ATTEMPTS = 5;
const PUZZLE_LOW_SOLVE_RATE = 0.5;
const OPENING_MIN_GAMES = 4;
const OPENING_NARROW_SHARE = 0.6;
const OPENING_WEAK_WIN_PCT = 40;
const COLOUR_MIN_GAMES = 3;
const COLOUR_GAP = 20;
const TIME_CONTROL_MIN_GAMES = 3;
const TIME_CONTROL_GAP = 150;
const ENDGAME_MIN_GAMES = 4;
const LONG_GAME_MOVES = 50;
const LONG_GAME_DECISIVE_MAX = 0.7;
const MAX_FOCUS_AREAS = 3;

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** "a", "a and b", or "a, b, and c". */
function listText(items: readonly string[]): string {
  const parts = items.filter((item) => item.length > 0);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0] ?? '';
  const last = parts.at(-1) ?? '';
  const head = parts.slice(0, -1).join(', ');
  return parts.length > 2 ? `${head}, and ${last}` : `${head} and ${last}`;
}

function activity(title: string, description: string, href: string | undefined): TrainingActivity {
  return {
    title,
    description,
    ...(href === undefined ? {} : { href })
  };
}

/** Sum the player's move labels and accuracy across completed game reviews. */
export function summarizeReviews(samples: readonly ReviewSample[]): ReviewInsights {
  let blunders = 0;
  let misses = 0;
  let mistakes = 0;
  let inaccuracies = 0;
  let accuracySum = 0;
  for (const sample of samples) {
    const counts = sample.review.counts[sample.color];
    blunders += counts.blunder;
    misses += counts.miss;
    mistakes += counts.mistake;
    inaccuracies += counts.inaccuracy;
    accuracySum += sample.review.accuracy[sample.color];
  }
  return {
    reviewedGames: samples.length,
    blunders,
    misses,
    mistakes,
    inaccuracies,
    averageAccuracy: samples.length === 0 ? null : Math.round(accuracySum / samples.length)
  };
}

function tacticsFocus(
  overview: Readonly<PlayerOverview>,
  reviews: Readonly<ReviewInsights>,
  puzzles: Readonly<PuzzleInsights>
): TrainingFocus | null {
  const blunderLoad = reviews.blunders + reviews.misses;
  const blunderRate = reviews.reviewedGames > 0 ? blunderLoad / reviews.reviewedGames : 0;
  const fromReviews =
    reviews.reviewedGames > 0 &&
    (blunderLoad >= TACTIC_BLUNDER_LOAD || blunderRate >= TACTIC_BLUNDERS_PER_GAME);

  const rated = overview.ratings.filter((entry) => entry.games >= TIME_CONTROL_MIN_GAMES);
  const gameRating = rated.length > 0 ? Math.max(...rated.map((entry) => entry.rating)) : null;
  const puzzleGap =
    puzzles.rating !== null && gameRating !== null ? gameRating - puzzles.rating : null;
  const fromPuzzles = puzzleGap !== null && puzzleGap >= PUZZLE_GAP_MEDIUM;
  const solveRate = puzzles.attempted > 0 ? puzzles.solved / puzzles.attempted : null;
  const fromSolving =
    solveRate !== null &&
    puzzles.attempted >= PUZZLE_MIN_ATTEMPTS &&
    solveRate < PUZZLE_LOW_SOLVE_RATE;
  if (!fromReviews && !fromPuzzles && !fromSolving) return null;

  const high =
    (fromReviews && blunderLoad >= TACTIC_HIGH_BLUNDER_LOAD) ||
    (puzzleGap !== null && puzzleGap >= PUZZLE_GAP_HIGH);
  const reasons: string[] = [];
  if (fromReviews) {
    reasons.push(
      `Your reviews show ${plural(reviews.blunders, 'blunder')} and ${plural(
        reviews.misses,
        'miss'
      )} across ${plural(reviews.reviewedGames, 'reviewed game')}.`
    );
  }
  if (fromPuzzles && puzzleGap !== null && puzzles.rating !== null && gameRating !== null) {
    reasons.push(
      `Your puzzle rating (${puzzles.rating}) is ${puzzleGap} points below your strongest game rating (${gameRating}).`
    );
  } else if (fromSolving && solveRate !== null) {
    reasons.push(
      `You have solved ${puzzles.solved} of ${puzzles.attempted} puzzles (${Math.round(solveRate * 100)}%).`
    );
  }

  return {
    id: 'tactics',
    title: 'Tactics & blunder reduction',
    reason: reasons.join(' '),
    priority: high ? 'high' : 'medium',
    activities: [
      activity(
        'Tactics puzzles',
        'Spend 15 minutes on fork, pin, skewer, and mate-in-2 puzzles; slow down before every move and check what the opponent threatens.',
        '/puzzles'
      ),
      activity(
        'Review your blunders',
        'Step through the blunders and misses in your reviewed games on the analysis board and write down the check you missed.',
        '/analysis'
      )
    ]
  };
}

function openingsFocus(overview: Readonly<PlayerOverview>): TrainingFocus | null {
  const top = overview.openings[0];
  if (!top) return null;
  const games = overview.totals.games;
  const share = games > 0 ? top.count / games : 0;
  const narrow = games >= OPENING_MIN_GAMES && share >= OPENING_NARROW_SHARE;
  const weak = top.count >= 2 && top.winPct < OPENING_WEAK_WIN_PCT;
  if (!narrow && !weak) return null;

  const reasons: string[] = [];
  if (narrow) {
    reasons.push(
      `The ${top.name} appears in ${top.count} of your ${games} recent games, so opponents can prepare one system against you.`
    );
  }
  if (weak) reasons.push(`You win ${top.winPct}% of your ${top.name} games.`);

  return {
    id: 'openings',
    title: 'Opening repertoire',
    reason: reasons.join(' '),
    priority: narrow && weak ? 'high' : 'medium',
    activities: [
      activity(
        `Review the ${top.name}`,
        'Look up its main ideas and typical middlegame plans, then note the first five moves you want to play.',
        '/classroom'
      ),
      activity(
        'Explore an alternative opening',
        'Pick one second opening for variety and try it in a casual game before adding it to your repertoire.',
        '/analysis'
      )
    ]
  };
}

function colourFocus(overview: Readonly<PlayerOverview>): TrainingFocus | null {
  const white = overview.resultByColor.white;
  const black = overview.resultByColor.black;
  if (white.games < COLOUR_MIN_GAMES || black.games < COLOUR_MIN_GAMES) return null;
  const gap = white.winPct - black.winPct;
  if (Math.abs(gap) < COLOUR_GAP) return null;

  const stronger: Color = gap > 0 ? 'white' : 'black';
  const weaker: Color = stronger === 'white' ? 'black' : 'white';
  const strongRecord = stronger === 'white' ? white : black;
  const weakRecord = weaker === 'white' ? white : black;

  return {
    id: 'colour-balance',
    title: 'Colour balance',
    reason: `You win ${strongRecord.winPct}% as ${stronger} but only ${weakRecord.winPct}% as ${weaker} across ${plural(weakRecord.games, 'game')}.`,
    priority: 'medium',
    activities: [
      activity(
        `Practice as ${weaker}`,
        `Play five slower games as ${weaker} and focus on a safe, familiar setup.`,
        '/'
      ),
      activity(
        `Learn a ${weaker} opening`,
        `Find a course or opening line you can trust as ${weaker} so every game starts with a plan.`,
        '/classroom'
      )
    ]
  };
}

function timeControlFocus(overview: Readonly<PlayerOverview>): TrainingFocus | null {
  const rated = overview.ratings
    .filter((entry) => entry.games >= TIME_CONTROL_MIN_GAMES)
    .toSorted((left, right) => right.rating - left.rating);
  const best = rated[0];
  const worst = rated.at(-1);
  if (!best || !worst || best === worst) return null;
  const gap = best.rating - worst.rating;
  if (gap < TIME_CONTROL_GAP) return null;

  return {
    id: 'time-control',
    title: 'Time-control focus',
    reason: `Your ${best.type} rating (${best.rating}) is ${gap} points above your ${worst.type} rating (${worst.rating}).`,
    priority: 'low',
    activities: [
      activity(
        `Play at your strongest pace (${best.type})`,
        'Spend most of your rated games at the time control where you already score best.',
        '/'
      ),
      activity(
        'Train calculation slowly',
        'Use the analysis board to calculate full lines without a clock, then bring that calm to faster games.',
        '/analysis'
      )
    ]
  };
}

function endgameFocus(overview: Readonly<PlayerOverview>): TrainingFocus | null {
  const games = overview.totals.games;
  const average = overview.averageGameLength;
  if (games < ENDGAME_MIN_GAMES || average === null || average < LONG_GAME_MOVES) return null;
  const decisiveRate = (overview.totals.wins + overview.totals.losses) / games;
  if (decisiveRate >= LONG_GAME_DECISIVE_MAX) return null;
  const drawPct = Math.round((overview.totals.draws / games) * 100);

  return {
    id: 'endgames',
    title: 'Endgame technique',
    reason: `Your recent games average ${average} moves and ${drawPct}% end in draws, so many of them reach an endgame.`,
    priority: 'medium',
    activities: [
      activity(
        'Study endgame positions',
        'Load positions from your long games on the analysis board and find the plans for each side in the final ten moves.',
        '/analysis'
      ),
      activity(
        'Take an endgame course',
        'Work through a classroom course on king and pawn endings, opposition, and rook endgames.',
        '/classroom'
      )
    ]
  };
}

function consistencyFocus(
  overview: Readonly<PlayerOverview>,
  reviews: Readonly<ReviewInsights>
): TrainingFocus {
  const reason =
    reviews.reviewedGames === 0
      ? `You have ${plural(overview.totals.games, 'recent game')} but none reviewed yet; reviewing your own games is the fastest way to find repeat mistakes.`
      : `${plural(reviews.reviewedGames, 'game')} reviewed so far — a weekly review habit turns results into progress.`;
  return {
    id: 'consistency',
    title: 'Consistency & game review',
    reason,
    priority: 'medium',
    activities: [
      activity(
        'Review your latest game',
        'Open a finished game and step through the key moments, noting one lesson to carry into the next game.',
        '/'
      ),
      activity(
        'Analyse a position you got wrong',
        'Recreate the critical position on the analysis board and compare your move with the engine line.',
        '/analysis'
      ),
      activity(
        'Check the basics',
        'Skim the how-to-play guide and glossary for anything that still feels uncertain.',
        '/learn'
      )
    ]
  };
}

function fundamentalsFocus(games: number): TrainingFocus {
  return {
    id: 'fundamentals',
    title: 'Chess fundamentals',
    reason: `No single weakness stands out yet from ${plural(games, 'recent game')}; strengthen the basics while the data builds.`,
    priority: 'low',
    activities: [
      activity(
        'Read the how-to-play guide',
        'Refresh the rules, special moves, and notation so nothing in a game needs guessing.',
        '/learn'
      ),
      activity(
        'Start a classroom course',
        'Work through a course on openings or tactics at your own pace.',
        '/classroom'
      )
    ]
  };
}

function planDay(
  day: string,
  focus: Readonly<TrainingFocus>,
  activityIndex: number,
  minutes: number
): TrainingDay {
  const chosen = focus.activities[activityIndex % focus.activities.length];
  return {
    day,
    focus: focus.title,
    activity: chosen?.title ?? focus.title,
    minutes,
    ...(chosen?.href === undefined ? {} : { href: chosen.href })
  };
}

function weekdaySchedule(
  first: Readonly<TrainingFocus>,
  second: Readonly<TrainingFocus>,
  third: Readonly<TrainingFocus> | undefined
): readonly TrainingDay[] {
  if (third === undefined) {
    return [
      planDay('Monday', first, 0, 30),
      planDay('Tuesday', second, 0, 25),
      planDay('Wednesday', first, 1, 30),
      planDay('Thursday', second, 1, 25),
      planDay('Friday', first, 2, 25)
    ];
  }
  return [
    planDay('Monday', first, 0, 30),
    planDay('Tuesday', second, 0, 25),
    planDay('Wednesday', third, 0, 25),
    planDay('Thursday', first, 1, 30),
    planDay('Friday', second, 1, 25)
  ];
}

/**
 * Spread the focus areas across Monday to Friday, then a review day and a
 * light rest day. Two focus areas alternate; three rotate across the week.
 */
export function buildWeeklyPlan(focuses: readonly TrainingFocus[]): readonly TrainingDay[] {
  const first = focuses[0];
  if (!first) return [];
  const second = focuses[1] ?? first;
  const weekdays = weekdaySchedule(first, second, focuses[2]);
  return [
    ...weekdays,
    {
      day: 'Saturday',
      focus: 'Review',
      activity: 'Review this week’s games and note one pattern to work on next week.',
      minutes: 20,
      href: '/'
    },
    {
      day: 'Sunday',
      focus: 'Rest',
      activity: 'Take a light day: a casual game or no chess at all.',
      minutes: 10
    }
  ];
}

function milestonesFor(
  focuses: readonly TrainingFocus[],
  overview: Readonly<PlayerOverview>
): readonly TrainingMilestone[] {
  const milestones: TrainingMilestone[] = [];
  for (const focus of focuses) {
    switch (focus.id) {
      case 'tactics':
        milestones.push(
          {
            id: 'tactics-puzzles',
            title: 'Solve 20 tactics puzzles without using hints',
            target: '20 puzzles'
          },
          {
            id: 'tactics-blunders',
            title: 'Review 5 games and halve your blunders and misses',
            target: '5 reviewed games'
          }
        );
        break;
      case 'openings':
        milestones.push(
          {
            id: 'openings-plan',
            title: `Write down a five-move plan for the ${overview.openings[0]?.name ?? 'main opening'}`,
            target: 'one opening plan'
          },
          {
            id: 'openings-games',
            title: 'Play 5 games in your main opening and review them',
            target: '5 games'
          }
        );
        break;
      case 'colour-balance':
        milestones.push({
          id: 'colour-games',
          title: 'Play 5 rated games as your weaker colour',
          target: '5 games'
        });
        break;
      case 'time-control':
        milestones.push({
          id: 'time-control-games',
          title: 'Play 5 games at your strongest time control and review each',
          target: '5 games'
        });
        break;
      case 'endgames':
        milestones.push({
          id: 'endgames-review',
          title: 'Analyse the final ten moves of 5 long games',
          target: '5 endgames'
        });
        break;
      case 'consistency':
        milestones.push({
          id: 'consistency-review',
          title: 'Review 5 of your finished games',
          target: '5 reviewed games'
        });
        break;
      default:
        milestones.push({
          id: 'fundamentals-guide',
          title: 'Read the how-to-play guide and look up three new terms',
          target: 'one guide pass'
        });
    }
  }
  return milestones;
}

/** Assemble the full training plan from the overview and local training data. */
export function buildTrainingPlan(inputs: Readonly<PlanInputs>): TrainingPlan {
  const { overview, reviews, puzzles } = inputs;
  const candidates = [
    tacticsFocus(overview, reviews, puzzles),
    openingsFocus(overview),
    colourFocus(overview),
    timeControlFocus(overview),
    endgameFocus(overview)
  ].filter((focus): focus is TrainingFocus => focus !== null);

  if (candidates.length < 2) candidates.push(consistencyFocus(overview, reviews));
  if (candidates.length < 2) candidates.push(fundamentalsFocus(overview.totals.games));

  const focusAreas = candidates
    .toSorted((left, right) => PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority])
    .slice(0, MAX_FOCUS_AREAS);

  const name = overview.name ?? overview.username;
  const puzzleNote = puzzles.rating === null ? '' : ` and a ${puzzles.rating} puzzle rating`;
  const summary = `${name}, this plan builds your ${listText(
    focusAreas.map((focus) => focus.title.toLowerCase())
  )} from your ${plural(
    overview.totals.games,
    'recent game'
  )} on ${PLATFORM_LABELS[overview.platform]}${puzzleNote}.`;

  return {
    profileId: overview.profileId,
    platform: overview.platform,
    username: overview.username,
    generatedAt: inputs.now,
    summary,
    focusAreas,
    weeklyPlan: buildWeeklyPlan(focusAreas),
    milestones: milestonesFor(focusAreas, overview)
  };
}
