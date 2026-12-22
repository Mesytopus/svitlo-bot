// Cloudflare D1 storage: a small key-value table, plus outages, boiler time and chats.
import { DEFAULT_CFG } from './config.js';

export let tablesReady = false;

export async function ensureTables(env) {
  if (tablesReady) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)'),
    env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS outages (id INTEGER PRIMARY KEY AUTOINCREMENT, start INTEGER NOT NULL, end INTEGER)',
    ),
    env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS boiler (day TEXT PRIMARY KEY, on_sec INTEGER NOT NULL DEFAULT 0)',
    ),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS chats (id INTEGER PRIMARY KEY)'),
  ]);
  tablesReady = true;
}

export async function getKV(env, k, def = null) {
  const r = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(k).first();
  return r ? JSON.parse(r.v) : def;
}

export async function setKV(env, k, v) {
  await env.DB.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
    .bind(k, JSON.stringify(v))
    .run();
}

export const getCfg = async (env) => (await getKV(env, 'cfg')) || structuredClone(DEFAULT_CFG);
