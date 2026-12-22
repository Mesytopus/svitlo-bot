import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dayRuns,
  describeDay,
  isPlannedOff,
  nextPlannedCut,
  type OutagePlan,
} from '../src/power/plan.ts';
import { dayPlan } from './fake-cloudflare.ts';

const at = (time: string) => Date.parse(`${time}+02:00`) / 1000; // Kyiv in winter

const plan: OutagePlan = {
  group: '1.1',
  fetchedAt: 0,
  days: { '2026-12-22': dayPlan([16, 20]), '2026-12-23': dayPlan([0, 2.5]) },
};

test('knows when a cut is planned', () => {
  assert.equal(isPlannedOff(plan, at('2026-12-22T15:59')), false);
  assert.equal(isPlannedOff(plan, at('2026-12-22T16:00')), true);
  assert.equal(isPlannedOff(plan, at('2026-12-22T20:00')), false);
  assert.equal(isPlannedOff(plan, at('2026-12-24T12:00')), null, 'not published yet');
});

test('finds the next cut, including after midnight', () => {
  assert.deepEqual(nextPlannedCut(plan, at('2026-12-22T11:04')), {
    start: at('2026-12-22T16:00'),
    end: at('2026-12-22T20:00'),
  });
  assert.deepEqual(nextPlannedCut(plan, at('2026-12-22T21:00')), {
    start: at('2026-12-23T00:00'),
    end: at('2026-12-23T02:30'),
  });
  assert.equal(nextPlannedCut(plan, at('2026-12-23T12:00')), null);
});

test('describes a day', () => {
  assert.equal(describeDay(dayPlan([4, 6], [16, 20.5])), 'немає 04:00–06:00, 16:00–20:30');
  assert.equal(describeDay(dayPlan()), 'без відключень');
  assert.deepEqual(dayRuns(dayPlan([0, 1])), [
    { start: 0, end: 2, on: false },
    { start: 2, end: 48, on: true },
  ]);
});
