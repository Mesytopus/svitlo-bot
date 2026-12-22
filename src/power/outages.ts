// Power cuts recorded at home, and the statistics about them.
import { OFFLINE_AFTER } from '../config.ts';
import type { Env } from '../env.ts';
import { dayKey, HALF_HOUR } from '../time.ts';
import { halfHourStart, isPlannedOff, type OutagePlan, type Period } from './plan.ts';

interface OutageRow {
  id: number;
  started_at: number;
  ended_at: number | null;
}

export async function startOutage(env: Env, start: number): Promise<void> {
  await env.DB.prepare('INSERT INTO outages (started_at) VALUES (?)').bind(start).run();
}

export async function recordOutage(env: Env, { start, end }: Period): Promise<void> {
  await env.DB.prepare('INSERT INTO outages (started_at, ended_at) VALUES (?, ?)')
    .bind(start, end)
    .run();
}

export async function findOpenOutage(env: Env): Promise<{ id: number; start: number } | null> {
  const row = await env.DB.prepare(
    'SELECT id, started_at FROM outages WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1',
  ).first<OutageRow>();
  return row && { id: row.id, start: row.started_at };
}

export async function endOutage(env: Env, id: number, end: number): Promise<void> {
  await env.DB.prepare('UPDATE outages SET ended_at = ? WHERE id = ?').bind(end, id).run();
}

export async function deleteOutage(env: Env, id: number): Promise<void> {
  await env.DB.prepare('DELETE FROM outages WHERE id = ?').bind(id).run();
}

export interface Outage extends Period {
  /** Over before the bot could notice it live; found later from the relay's uptime. */
  isShort: boolean;
}

/** Outages between two moments, cut to fit. One that is still going on ends at `to`. */
export async function listOutages(env: Env, from: number, to: number): Promise<Outage[]> {
  const { results } = await env.DB.prepare(
    'SELECT id, started_at, ended_at FROM outages WHERE COALESCE(ended_at, ?) > ? ORDER BY id',
  )
    .bind(to, from)
    .all<OutageRow>();
  return results
    .map((row) => ({
      start: Math.max(row.started_at, from),
      end: Math.min(row.ended_at ?? to, to),
      isShort: row.ended_at !== null && row.ended_at - row.started_at < OFFLINE_AFTER,
    }))
    .filter(({ start, end }) => end > start);
}

export async function addBoilerTime(env: Env, at: number, seconds: number): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO boiler_usage (day, seconds) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET seconds = seconds + excluded.seconds',
  )
    .bind(dayKey(at), seconds)
    .run();
}

export interface Statistics {
  count: number;
  shortCount: number;
  total: number;
  longest: number;
  planned: number;
  unplanned: number;
  boilerOn: number;
}

export async function collectStatistics(
  env: Env,
  plan: OutagePlan | null,
  from: number,
  to: number,
): Promise<Statistics> {
  const outages = await listOutages(env, from, to);
  const usage = await env.DB.prepare(
    'SELECT COALESCE(SUM(seconds), 0) AS seconds FROM boiler_usage WHERE day >= ?',
  )
    .bind(dayKey(from))
    .first<{ seconds: number }>();

  const statistics: Statistics = {
    count: outages.length,
    shortCount: outages.filter(({ isShort }) => isShort).length,
    total: 0,
    longest: 0,
    planned: 0,
    unplanned: 0,
    boilerOn: usage?.seconds ?? 0,
  };
  for (const { start, end } of outages) {
    const length = end - start;
    statistics.total += length;
    statistics.longest = Math.max(statistics.longest, length);
    for (let from = start; from < end; ) {
      const until = Math.min(end, halfHourStart(from) + HALF_HOUR);
      const plannedOff = isPlannedOff(plan, from);
      if (plannedOff === true) statistics.planned += until - from;
      if (plannedOff === false) statistics.unplanned += until - from;
      from = until;
    }
  }
  return statistics;
}
