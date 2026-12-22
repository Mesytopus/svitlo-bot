import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { blocksText, inSched, parseSched } from '../src/schedule.js';
import { plan, runEvening } from './helpers.js';

test('reads a schedule that crosses midnight', () => {
  const sched = parseSched(['23:00-07:00']);
  assert.equal(inSched(sched, 2 * 60), true);
  assert.equal(inSched(sched, 12 * 60), false);
  assert.equal(parseSched(['25:00-07:00']), null);
});

test('describes a planned outage', () => {
  assert.equal(blocksText(plan['2026-12-22']), 'немає 16:00–20:00');
});

test('warns ahead, reports the outage and the return of power', async () => {
  const { calls, statuses } = await runEvening(worker, '1.1');
  const texts = calls.map(([, b]) => b.text || b.caption || '').filter(Boolean);
  const count = (s) => texts.filter((x) => x.startsWith(s)).length;
  assert.equal(count('⏰ О 16:00'), 1);
  assert.equal(count('🔴 Світло зникло'), 1);
  assert.equal(count('🟢 Світло є (19:5'), 1);
  assert.deepEqual(statuses, [403, 403]);
});
