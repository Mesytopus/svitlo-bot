// Bot state in Cloudflare D1: a typed key-value table.
import type { BoilerSettings } from './boiler.ts';
import { DEFAULT_SCHEDULE } from './config.ts';
import type { Env } from './env.ts';
import type { OutagePlan } from './power/plan.ts';

export interface RelayStatus {
  online: boolean;
  lastSeen: number;
  /** When the power last came back. */
  powerSince: number;
  /** True while the relay lets power through to the boiler. */
  output: boolean;
  temperature: number | null;
  rssi: number | null;
}

export interface LiveCard {
  messageId: number;
  postedAt: number;
  /** Set when the card carries a chart: which version of it. */
  chartVersion?: string;
  /** No automatic updates before this time, while someone is using a menu on the card. */
  pausedUntil?: number;
}

interface State {
  boiler: BoilerSettings;
  relay: RelayStatus;
  plan: OutagePlan;
  /** Outage group picked with /queue. */
  group: string;
  /** Start of the planned cut the bot has already warned about. */
  warnedAbout: number;
  /** Chat that can control the boiler. */
  owner: number;
  /** One-time code that lets the next chat in. */
  invite: string | null;
  /** Live card of each chat, by chat id. */
  liveCards: Record<string, LiveCard>;
  /** The worker's own address, for chart links. */
  origin: string;
  webhookSecret: string;
  chartSecret: string;
  /** The last chart Telegram has downloaded, to send it again without redrawing. */
  chartFile: { version: string; fileId: string };
}

export async function readState<Key extends keyof State>(
  env: Env,
  key: Key,
): Promise<State[Key] | null> {
  const row = await env.DB.prepare('SELECT value FROM state WHERE key = ?')
    .bind(key)
    .first<{ value: string }>();
  return row ? JSON.parse(row.value) : null;
}

export async function writeState<Key extends keyof State>(
  env: Env,
  key: Key,
  value: State[Key],
): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  )
    .bind(key, JSON.stringify(value))
    .run();
}

export async function readBoiler(env: Env): Promise<BoilerSettings> {
  return (await readState(env, 'boiler')) ?? { schedule: DEFAULT_SCHEDULE, override: null };
}

/** Reads a secret, creating it the first time. */
export async function ensureSecret(
  env: Env,
  key: 'webhookSecret' | 'chartSecret',
): Promise<string> {
  const saved = await readState(env, key);
  if (saved) return saved;
  const secret = randomCode();
  await writeState(env, key, secret);
  return secret;
}

export const randomCode = () => crypto.randomUUID().replaceAll('-', '');
