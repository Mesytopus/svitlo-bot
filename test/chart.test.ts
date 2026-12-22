import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { drawChart } from '../src/chart/chart.ts';
import type { Home } from '../src/home.ts';
import { dayPlan } from './fake-cloudflare.ts';

const at = (time: string) => Date.parse(`${time}+02:00`) / 1000; // Kyiv in winter

const home: Home = {
  at: at('2026-12-22T12:00'),
  boiler: { schedule: [], override: null },
  relay: null,
  plan: { group: '1.1', fetchedAt: 0, days: { '2026-12-22': dayPlan([16, 20]) } },
  outagesToday: [
    { start: at('2026-12-22T06:00'), end: at('2026-12-22T08:00'), isShort: false },
    { start: at('2026-12-22T10:00'), end: at('2026-12-22T10:01'), isShort: true },
  ],
};

/** Reads a PNG made by the bot and returns the color at a point. */
function openPng(png: Uint8Array): (x: number, y: number) => string {
  const view = new DataView(png.buffer);
  const chunks: Record<string, Uint8Array> = {};
  for (let i = 8; i < png.length; ) {
    const length = view.getUint32(i);
    const type = new TextDecoder().decode(png.subarray(i + 4, i + 8));
    chunks[type] = png.subarray(i + 8, i + 8 + length);
    i += length + 12;
  }
  const width = view.getUint32(16);
  const rows = inflateSync(chunks.IDAT);
  assert.equal(rows.length, (width + 1) * view.getUint32(20));
  return (x, y) => {
    const entry = rows[y * (width + 1) + 1 + x] * 3;
    return Buffer.from(chunks.PLTE.subarray(entry, entry + 3)).toString('hex');
  };
}

test('draws the plan and what really happened', async () => {
  const colorAt = openPng(await drawChart(home));
  const x = (hour: number) => Math.round(40 + (880 * hour) / 24);
  const [yellow, grey, track, red] = ['ffd60a', '4a4a4e', '2c2c2e', 'ff453a'];

  assert.equal(colorAt(x(3), 200), yellow, 'plan: power at 03:00');
  assert.equal(colorAt(x(18), 200), grey, 'plan: cut at 18:00');
  assert.equal(colorAt(x(3), 400), yellow, 'fact: power at 03:00');
  assert.equal(colorAt(x(7), 400), grey, 'fact: no power at 07:00');
  assert.equal(colorAt(x(10), 400), yellow, 'fact: a one-minute cut is not drawn');
  assert.equal(colorAt(x(18), 400), track, 'fact: 18:00 has not come yet');
  assert.equal(colorAt(x(12), 300), red, 'the red line is now');
  assert.equal(colorAt(60, 600), track, 'nothing is published for tomorrow');
});
