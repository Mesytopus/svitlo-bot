// Stand-ins for the outside world: Cloudflare D1, Telegram, the plan source and the clock.
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { TestContext } from 'node:test';
import type { Env } from '../src/env.ts';
import worker from '../src/index.ts';

const schema = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');

function fakeD1(): D1Database {
  const database = new DatabaseSync(':memory:');
  database.exec(schema);
  const prepare = (sql: string, values: SQLInputValue[] = []) => ({
    bind: (...next: SQLInputValue[]) => prepare(sql, next),
    first: async () => database.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: database.prepare(sql).all(...values) }),
    run: async () => database.prepare(sql).run(...values),
  });
  return { prepare } as unknown as D1Database;
}

export interface TelegramCall {
  method: string;
  // biome-ignore lint/suspicious/noExplicitAny: every method has its own payload
  payload: any;
}

const OWNER = 1;
const RELAY_KEY = 'relay-key';
const BOT_TOKEN = '123:token';

/** A bot in its own small world, where every minute is under control. */
export class TestBot {
  readonly calls: TelegramCall[] = [];
  /** The published plan for the group 1.1, by day. */
  plan: Record<string, string> = {};
  relayIsOnline = true;
  /** Seconds since the relay started. */
  uptime = 7200;
  lastReply: { schedule: number[][]; override: { on: boolean; until: number } | null } | null =
    null;

  readonly #context: TestContext;
  readonly #env: Env = { DB: fakeD1(), BOT_TOKEN, RELAY_KEY };

  constructor(context: TestContext, start: string) {
    this.#context = context;
    context.mock.timers.enable({ apis: ['Date'], now: Date.parse(start) });
    context.mock.method(globalThis, 'fetch', this.#answer);
  }

  /** Setup page, then the owner's personal link. */
  static async start(context: TestContext, start: string, plan = {}): Promise<TestBot> {
    const bot = new TestBot(context, start);
    bot.plan = plan;
    await bot.request('/setup', {
      method: 'POST',
      body: new URLSearchParams({ token: BOT_TOKEN }),
    });
    await bot.say(`/start ${await bot.readState('invite')}`);
    return bot;
  }

  request(path: string, init?: RequestInit): Promise<Response> {
    const request = new Request(`https://bot.test${path}`, init);
    return Promise.resolve(worker.fetch(request as never, this.#env));
  }

  async say(text: string, chatId = OWNER): Promise<TelegramCall[]> {
    return this.#update({ message: { message_id: 0, chat: { id: chatId }, text } });
  }

  async press(data: string, messageId: number, chatId = OWNER): Promise<TelegramCall[]> {
    const message = { message_id: messageId, chat: { id: chatId }, photo: [{ file_id: 'x' }] };
    return this.#update({ callback_query: { id: '1', data, message } });
  }

  async heartbeat(message: object = {}): Promise<Response> {
    const { uptime } = this;
    const body = { key: RELAY_KEY, uptime, output: true, temperature: 40, rssi: -50, ...message };
    return this.request('/heartbeat', { method: 'POST', body: JSON.stringify(body) });
  }

  /** Lets the time pass: a heartbeat and a run of the watchdog every minute. */
  async wait(minutes: number): Promise<TelegramCall[]> {
    const before = this.calls.length;
    for (let i = 0; i < minutes; i++) {
      this.#context.mock.timers.tick(60_000);
      this.uptime += 60;
      if (this.relayIsOnline) this.lastReply = await (await this.heartbeat()).json();
      await worker.scheduled({} as never, this.#env);
    }
    return this.calls.slice(before);
  }

  async readState(key: string): Promise<unknown> {
    const query = this.#env.DB.prepare('SELECT value FROM state WHERE key = ?').bind(key);
    const row = await query.first<{ value: string }>();
    return row && JSON.parse(row.value);
  }

  async #update(update: object): Promise<TelegramCall[]> {
    const before = this.calls.length;
    await this.request('/telegram', {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': String(await this.readState('webhookSecret')) },
      body: JSON.stringify(update),
    });
    return this.calls.slice(before);
  }

  #answer = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (!url.startsWith('https://api.telegram.org/')) {
      const days = Object.entries(this.plan).map(([day, plan]) => [day, { '1.1': plan }]);
      return Response.json({
        checkedAt: new Date().toISOString(),
        days: Object.fromEntries(days),
      });
    }
    const method = url.split('/').at(-1) ?? '';
    this.calls.push({ method, payload: JSON.parse(String(init?.body)) });
    const photo = [{ file_id: `file-${this.calls.length}` }];
    const result = { message_id: this.calls.length, username: 'test_bot', photo };
    return Response.json({ ok: true, result });
  };
}

/** What people read: message texts and captions. */
export const texts = (calls: TelegramCall[]): string[] =>
  calls
    .map(({ payload }) => payload.text ?? payload.caption ?? payload.media?.caption)
    .filter((text) => typeof text === 'string');

/** A day with planned cuts: dayPlan([16, 20]) has no power from 16:00 to 20:00. */
export const dayPlan = (...cuts: [from: number, to: number][]): string =>
  Array.from({ length: 48 }, (_, i) =>
    cuts.some(([from, to]) => i / 2 >= from && i / 2 < to) ? '1' : '0',
  ).join('');
