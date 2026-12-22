import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type BoilerSettings,
  catchUpUntil,
  effectiveSchedule,
  extraHeating,
  formatSteps,
  isScheduled,
  parseSchedule,
} from '../src/boiler.ts';
import type { OutagePlan } from '../src/power/plan.ts';
import { dayPlan } from './fake-cloudflare.ts';

const at = (time: string) => Date.parse(`${time}+02:00`) / 1000; // Kyiv in winter

const evening: BoilerSettings = { schedule: [[16 * 60, 18 * 60]], override: null };

const planFor = (day: string): OutagePlan => ({
  group: '1.1',
  fetchedAt: 0,
  days: { '2026-12-22': day },
});

test('reads schedules, including ones that cross midnight', () => {
  const night = parseSchedule(['23:00-07:00']);
  assert.deepEqual(night, [[1380, 420]]);
  assert.equal(isScheduled(night, 2 * 60), true);
  assert.equal(isScheduled(night, 12 * 60), false);
  for (const wrong of ['25:00-07:00', '07:00-07:00', '7-9', '10:60-11:00']) {
    assert.equal(parseSchedule([wrong]), null, wrong);
  }
});

test('heats earlier when a planned cut takes the whole window', () => {
  const steps = extraHeating(evening, planFor(dayPlan([16, 20])), at('2026-12-22T11:00'));
  assert.equal(formatSteps(steps), '14:00–16:00');
});

test('skips over an earlier cut when it needs to heat before it', () => {
  const plan = planFor(dayPlan([14, 15], [16, 18]));
  const steps = extraHeating(evening, plan, at('2026-12-22T11:00'));
  assert.equal(formatSteps(steps), '13:00–14:00, 15:00–16:00');
  assert.deepEqual(effectiveSchedule(evening, plan, at('2026-12-22T11:00')), [
    [13 * 60, 14 * 60],
    [15 * 60, 18 * 60],
  ]);
});

test('keeps the schedule as it is without cuts', () => {
  assert.deepEqual(extraHeating(evening, planFor(dayPlan()), at('2026-12-22T11:00')), []);
  assert.deepEqual(extraHeating(evening, null, at('2026-12-22T11:00')), []);
});

test('catches up after an unplanned cut, but not after a short one', () => {
  const { schedule } = evening;
  const start = at('2026-12-22T16:00');
  assert.equal(catchUpUntil(schedule, start, at('2026-12-22T17:00')), at('2026-12-22T19:00'));
  assert.equal(catchUpUntil(schedule, start, at('2026-12-22T16:20')), null);
  assert.equal(catchUpUntil(schedule, start, at('2026-12-22T19:00')), null, 'window is over');
});
