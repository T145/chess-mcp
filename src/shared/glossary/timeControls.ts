import type { GlossaryEntry } from '../glossary.js';

/** Entries for the Time Controls category. */
export const TIME_ENTRIES: readonly GlossaryEntry[] = [
  {
    id: 'time-control',
    term: 'Time control',
    category: 'Time Controls',
    definition:
      'The rules for how much time each player has: a base time, an optional increment or delay, and the category (bullet, blitz, rapid, classical, or daily).',
    seeAlso: ['clock', 'increment', 'untimed']
  },
  {
    id: 'bullet',
    term: 'Bullet',
    category: 'Time Controls',
    definition:
      'Very fast chess, usually under three minutes per player with little or no increment.',
    seeAlso: ['blitz', 'rapid', 'time-control']
  },
  {
    id: 'blitz',
    term: 'Blitz',
    category: 'Time Controls',
    definition: 'Fast chess, typically three to five minutes per player.',
    seeAlso: ['bullet', 'rapid', 'time-control']
  },
  {
    id: 'rapid',
    term: 'Rapid',
    category: 'Time Controls',
    definition: 'Medium-paced chess, typically around ten to twenty-five minutes per player.',
    seeAlso: ['blitz', 'classical', 'time-control']
  },
  {
    id: 'classical',
    term: 'Classical',
    category: 'Time Controls',
    definition:
      'Slow chess with a long time limit, often an hour or more per player, allowing deep calculation.',
    seeAlso: ['rapid', 'time-control']
  },
  {
    id: 'daily',
    term: 'Daily',
    category: 'Time Controls',
    definition:
      'Correspondence-style chess where each player has one or more days per move rather than minutes on a running clock.',
    aliases: ['correspondence'],
    seeAlso: ['time-control', 'clock']
  },
  {
    id: 'increment',
    term: 'Increment',
    category: 'Time Controls',
    definition:
      "Time added to a player's clock after each move they make, so a game cannot run out of time while the players keep moving.",
    aliases: ['fischer increment'],
    seeAlso: ['delay', 'time-control']
  },
  {
    id: 'delay',
    term: 'Delay',
    category: 'Time Controls',
    definition:
      'A short period at the start of each turn that does not count against the clock, giving players extra thinking time without adding to their bank.',
    seeAlso: ['increment', 'time-control']
  },
  {
    id: 'clock',
    term: 'Clock',
    category: 'Time Controls',
    definition:
      "The timer that measures each player's remaining thinking time. Time runs only on the active player's side of the clock.",
    seeAlso: ['time-control', 'timeout', 'flag']
  },
  {
    id: 'flag',
    term: 'Flag',
    category: 'Time Controls',
    definition:
      'The indicator on an analog clock that falls when the player\'s time runs out; "flag fall" means a timeout.',
    seeAlso: ['timeout', 'clock']
  },
  {
    id: 'untimed',
    term: 'Untimed',
    category: 'Time Controls',
    definition: 'A game played with no clock, so nobody can lose on time.',
    seeAlso: ['time-control', 'clock']
  }
];
