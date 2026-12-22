import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayPlan, TestBot, texts } from './fake-cloudflare.ts';

const MORNING = '2026-12-22T09:00:00Z'; // 11:00 in Kyiv
const plan = { '2026-12-22': dayPlan([16, 20]) };

const countStarting = (messages: string[], start: string) =>
  messages.filter((message) => message.startsWith(start)).length;

test('an evening with a planned cut', async (t) => {
  const bot = await TestBot.start(t, MORNING, plan);
  const before = texts(await bot.wait(301));
  assert.equal(countStarting(before, '⏰ О 16:00 за графіком вимкнуть світло'), 1);
  assert.equal(countStarting(before, '🔴'), 0);

  bot.relayIsOnline = false; // 16:01
  const during = texts(await bot.wait(236));
  assert.equal(countStarting(during, '🔴 Світло зникло ~16:01 — за графіком'), 1);
  assert.ok(during.some((text) => text.includes('За графіком світло з 20:00')));

  bot.relayIsOnline = true;
  bot.uptime = -40; // Starts 20 seconds before the next heartbeat, at 19:58
  const after = texts(await bot.wait(5));
  assert.equal(countStarting(after, '🟢 Світло є (19:57). Не було 3 год 56 хв.'), 1);
});

test('an unplanned cut during heating is made up for', async (t) => {
  const bot = await TestBot.start(t, MORNING, { '2026-12-22': dayPlan() });
  await bot.wait(300);
  bot.relayIsOnline = false; // 16:00
  const during = texts(await bot.wait(60));
  assert.ok(during.some((text) => text.includes('позапланово')));

  bot.relayIsOnline = true;
  bot.uptime = 0;
  const after = texts(await bot.wait(1));
  assert.ok(after.some((text) => text.includes('догріваю до 19:01')));
  assert.equal(bot.lastReply?.override?.on, true);
});

test('a lost internet connection is not an outage', async (t) => {
  const bot = await TestBot.start(t, MORNING, plan);
  await bot.wait(5);
  bot.relayIsOnline = false;
  await bot.wait(10);
  bot.relayIsOnline = true; // Its uptime kept growing, so the power was there
  const after = texts(await bot.wait(1));
  assert.equal(countStarting(after, '✅ Хибна тривога'), 1);
  assert.match(texts(await bot.say('/today'))[0], /Відключень: 0/);
});

test('the relay gets a schedule that works around the cut', async (t) => {
  const bot = await TestBot.start(t, MORNING, plan);
  await bot.wait(2);
  assert.deepEqual(bot.lastReply, {
    schedule: [
      [0, 7 * 60],
      [14 * 60, 18 * 60],
      [23 * 60, 24 * 60],
    ],
    override: null,
  });
});

test('the live card stays one message', async (t) => {
  const bot = await TestBot.start(t, MORNING, plan);
  const calls = await bot.wait(30);
  const methods = new Set(calls.map(({ method }) => method));
  assert.deepEqual(methods, new Set(['editMessageCaption', 'editMessageMedia']));
  assert.equal(new Set(calls.map(({ payload }) => payload.message_id)).size, 1);
});

test('guests can look but not control', async (t) => {
  const guest = 2;
  const bot = await TestBot.start(t, MORNING, plan);
  assert.match(texts(await bot.say('/start', guest))[0], /Попросіть код/);
  assert.equal((await bot.say('/svitlo', guest)).length, 0, 'strangers get no answer');

  const [invitation] = texts(await bot.say('/invite'));
  const code = invitation.split('/start ')[1];
  assert.match(texts(await bot.say(`/start ${code}`, guest))[0], /Підписано/);
  assert.match(texts(await bot.say(`/start ${code}`, 3))[0], /Попросіть код/, 'used only once');

  for (const command of ['/on 2', '/off', '/schedule off', '/queue 2.1', '/invite']) {
    assert.match(texts(await bot.say(command, guest))[0], /^🔒/, command);
  }
  assert.match(texts(await bot.press('boiler-on:1', 5, guest))[0], /^🔒/);
  assert.equal(await bot.readState('boiler'), null, 'nothing has changed');
});

test('the owner controls the boiler with buttons and commands', async (t) => {
  const bot = await TestBot.start(t, MORNING, plan);
  assert.match(texts(await bot.say('/on 2'))[0], /до 13:00/);
  assert.match(texts(await bot.press('boiler-off', 99))[0], /Вимкнено вручну, доки/);
  await bot.press('boiler-auto', 99);
  assert.match(texts(await bot.say('/schedule 22:00-06:00'))[0], /Новий розклад: 22:00–06:00/);
  assert.match(texts(await bot.say('/schedule 99:00-06:00'))[0], /Не зрозумів/);
  assert.deepEqual(await bot.readState('boiler'), { schedule: [[1320, 360]], override: null });
});

test('nobody gets in without the right secret', async (t) => {
  const bot = await TestBot.start(t, MORNING, plan);
  assert.equal((await bot.heartbeat({ key: 'wrong' })).status, 403);
  assert.equal((await bot.request('/telegram', { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await bot.request('/chart.png?secret=wrong')).status, 403);

  const body = new URLSearchParams({ token: 'wrong' });
  assert.equal((await bot.request('/setup', { method: 'POST', body })).status, 403);
  assert.equal((await bot.request('/anything')).status, 404);
});

test('Telegram can download the chart', async (t) => {
  const bot = await TestBot.start(t, MORNING, plan);
  const photo = bot.calls.find(({ method }) => method === 'sendPhoto')?.payload.photo;
  const { pathname, search } = new URL(photo);
  const response = await bot.request(pathname + search);
  assert.equal(response.headers.get('content-type'), 'image/png');
  const start = new Uint8Array(await response.arrayBuffer()).subarray(1, 4);
  assert.equal(new TextDecoder().decode(start), 'PNG');
});
