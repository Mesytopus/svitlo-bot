import { DatabaseSync } from 'node:sqlite';

// A tiny stand-in for Cloudflare D1, backed by in-memory SQLite.
export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql) => {
    let args = [];
    const st = {
      bind: (...a) => ((args = a), st),
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => db.prepare(sql).run(...args),
    };
    return st;
  };
  return { prepare, batch: (list) => Promise.all(list.map((s) => s.run())) };
}

// Plan used in the tests: no power 16:00-20:00 every day.
const DAY = '0'.repeat(32) + '1'.repeat(8) + '0'.repeat(8);
export const plan = { '2026-12-21': DAY, '2026-12-22': DAY, '2026-12-23': DAY };

// Runs a whole evening against a worker and returns every Telegram call it makes.
export async function runEvening(worker, group) {
  const calls = [];
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  let clock = Date.parse('2026-12-22T09:00:00Z'); // 11:00 in Kyiv
  Date.now = () => clock;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.telegram.org/')) {
      return Response.json({
        checkedAt: new Date(clock).toISOString(),
        days: Object.fromEntries(Object.entries(plan).map(([d, s]) => [d, { [group]: s }])),
      });
    }
    const method = String(url).split('/').pop();
    calls.push([method, JSON.parse(init.body)]);
    return Response.json({ ok: true, result: { message_id: calls.length, username: 'test_bot' } });
  };
  const env = { DB: fakeD1() };
  const kv = async (k, v) =>
    env.DB.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
      .bind(k, JSON.stringify(v))
      .run();
  const post = (path, body, headers = {}) =>
    worker.fetch(
      new Request('https://bot.test' + path, { method: 'POST', body: JSON.stringify(body), headers }),
      env,
    );
  const tick = async () => {
    const jobs = [];
    await worker.scheduled({}, env, { waitUntil: (p) => jobs.push(p) });
    await Promise.all(jobs);
  };
  const say = (text) =>
    post('/tg', { message: { text, chat: { id: 1 } } }, { 'X-Telegram-Bot-Api-Secret-Token': 'secret' });
  const statuses = [];
  let last;
  try {
    await worker.fetch(new Request('https://bot.test/'), env);
    await kv('token', 'test');
    await kv('whsec', 'secret');
    await kv('queue', group);
    await kv('hookv', 3);
    await kv('livev', 3);
    await say('/start');
    let up = 3600;
    for (let m = 0; m < 600; m++) {
      const off = m >= 302 && m < 538; // power goes at 16:02, returns at 19:58
      if (!off) {
        up = m === 538 ? 20 : up + 60;
        last = await (await post('/hb', { id: 'relay', up, output: true, temp: 40, rssi: -50 })).json();
      }
      await tick();
      clock += 60000;
    }
    for (const c of ['/svitlo', '/boiler', '/today', '/schedule 23:00-06:00', '/on 2']) await say(c);
    statuses.push((await post('/hb', { id: 'stranger' })).status);
    statuses.push((await post('/tg', {}, {})).status);
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  }
  return { calls, last, statuses };
}
