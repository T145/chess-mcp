import { describe, expect, it } from 'vitest';

import type { GameClock } from '../src/shared/protocol.js';
import {
  TIME_CONTROL_CATEGORIES,
  TIME_CONTROL_PRESETS,
  describeTimeControl,
  findTimeControlPreset,
  formatClockLine,
  formatClockTime,
  formatMoveDuration,
  remainingMs,
  timeControlIds,
  toClockConfig
} from '../src/shared/timeControl.js';

describe('time control presets', { tags: ['unit'] }, () => {
  it('pins every preset id, label, category and duration', () => {
    expect(
      TIME_CONTROL_PRESETS.map((preset) => [
        preset.id,
        preset.category,
        preset.label,
        preset.baseMs,
        preset.incrementMs,
        preset.bankCapMs ?? null
      ])
    ).toEqual([
      ['1+0', 'bullet', '1 min', 60_000, 0, null],
      ['1+1', 'bullet', '1 + 1', 60_000, 1_000, null],
      ['2+1', 'bullet', '2 + 1', 120_000, 1_000, null],
      ['3+0', 'blitz', '3 min', 180_000, 0, null],
      ['3+2', 'blitz', '3 + 2', 180_000, 2_000, null],
      ['5+0', 'blitz', '5 min', 300_000, 0, null],
      ['10+0', 'rapid', '10 min', 600_000, 0, null],
      ['10+5', 'rapid', '10 + 5', 600_000, 5_000, null],
      ['15+10', 'rapid', '15 + 10', 900_000, 10_000, null],
      ['1d', 'daily', '1 day', 86_400_000, 86_400_000, 86_400_000],
      ['3d', 'daily', '3 days', 259_200_000, 259_200_000, 259_200_000],
      ['7d', 'daily', '7 days', 604_800_000, 604_800_000, 604_800_000]
    ]);
  });

  it('labels the four ranked categories', () => {
    expect(TIME_CONTROL_CATEGORIES).toEqual([
      { id: 'bullet', label: 'Bullet' },
      { id: 'blitz', label: 'Blitz' },
      { id: 'rapid', label: 'Rapid' },
      { id: 'daily', label: 'Daily' }
    ]);
  });

  it('lists the catalog ids for an error message', () => {
    expect(timeControlIds()).toBe('1+0, 1+1, 2+1, 3+0, 3+2, 5+0, 10+0, 10+5, 15+10, 1d, 3d, 7d');
  });

  it('looks presets up case-insensitively and rejects unknown ids', () => {
    expect(findTimeControlPreset('10+5')?.baseMs).toBe(600_000);
    expect(findTimeControlPreset(' 3D ')?.category).toBe('daily');
    expect(findTimeControlPreset('99+1')).toBeNull();
  });

  it('caps daily banks so time does not accumulate', () => {
    const day = findTimeControlPreset('1d');
    expect(day?.bankCapMs).toBe(86_400_000);
    expect(day ? toClockConfig(day).bankCapMs : null).toBe(86_400_000);
    expect(day ? 'id' in toClockConfig(day) : true).toBe(false);
  });

  it('leaves the cap off a clock that never accumulates', () => {
    const blitz = findTimeControlPreset('3+2');
    expect(blitz).not.toBeNull();
    const config = toClockConfig(blitz!);
    expect('bankCapMs' in config).toBe(false);
    expect(config).toEqual({
      category: 'blitz',
      label: '3 + 2',
      baseMs: 180_000,
      incrementMs: 2_000
    });
  });
});

describe('clock helpers', { tags: ['unit'] }, () => {
  const clock: GameClock = {
    category: 'blitz',
    label: '3 + 2',
    baseMs: 180_000,
    incrementMs: 2_000,
    whiteMs: 180_000,
    blackMs: 120_000,
    turn: 'white',
    turnStartedAt: 1_000
  };

  it('charges only the side to move for elapsed time', () => {
    expect(remainingMs(clock, 'white', 1_000)).toBe(180_000);
    expect(remainingMs(clock, 'white', 31_000)).toBe(150_000);
    expect(remainingMs(clock, 'black', 31_000)).toBe(120_000);
  });

  it('never reports negative time and freezes a stopped clock', () => {
    expect(remainingMs(clock, 'white', 10_000_000)).toBe(0);
    expect(remainingMs({ ...clock, turnStartedAt: null }, 'white', 10_000_000)).toBe(180_000);
  });

  it('formats mm:ss, tenths under 20s, and daily values', () => {
    expect(formatClockTime(600_000, 'rapid')).toBe('10:00');
    expect(formatClockTime(65_400, 'blitz')).toBe('1:05');
    expect(formatClockTime(9_850, 'blitz')).toBe('0:09.8');
    expect(formatClockTime(86_400_000, 'daily')).toBe('1d 0h');
    expect(formatClockTime(3_600_000, 'daily')).toBe('1h');
    // The tenths rule starts strictly below 20 s, so exactly 20 s is whole.
    expect(formatClockTime(20_000, 'blitz')).toBe('0:20');
    // An hour and more gains an hours field.
    expect(formatClockTime(3_600_000, 'blitz')).toBe('1:00:00');
    // A daily clock under an hour reports minutes, never hours.
    expect(formatClockTime(59_999, 'daily')).toBe('0m');
    expect(formatClockTime(120_000, 'daily')).toBe('2m');
  });

  it('formats a move duration in seconds, then minutes and seconds', () => {
    expect(formatMoveDuration(0)).toBe('0.0s');
    expect(formatMoveDuration(1_400)).toBe('1.4s');
    expect(formatMoveDuration(59_960)).toBe('1m');
    expect(formatMoveDuration(60_000)).toBe('1m');
    expect(formatMoveDuration(125_000)).toBe('2m 5s');
    expect(formatMoveDuration(-50)).toBe('0.0s');
  });

  it('summarises both clocks and names the side to move', () => {
    expect(formatClockLine(clock, 'black', 1_000)).toBe(
      'Clock: 3 + 2 (+2s) — White 3:00 · Black 2:00 · Black to move'
    );
    // With Black on the move the line charges Black's clock and freezes White's.
    expect(formatClockLine({ ...clock, turn: 'black' }, 'black', 31_000)).toBe(
      'Clock: 3 + 2 (+2s) — White 3:00 · Black 1:30 · Black to move'
    );
  });

  it('describes increments and the daily per-move allowance', () => {
    expect(describeTimeControl(clock)).toBe('3 + 2');
    // The pace comes from the numbers, so a stale label cannot override them.
    expect(
      describeTimeControl({
        category: 'rapid',
        label: 'Casual',
        baseMs: 600_000,
        incrementMs: 5_000
      })
    ).toBe('10 + 5');
    expect(
      describeTimeControl({ category: 'daily', label: '3 days', baseMs: 1, incrementMs: 1 })
    ).toBe('3 days per move');
  });
});
