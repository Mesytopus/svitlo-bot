// The smart relay on the boiler. Its heartbeat every minute is how the bot knows the power is on.
import { activeOverride, catchUpUntil, effectiveSchedule } from '../boiler.ts';
import { OFFLINE_AFTER } from '../config.ts';
import type { Env } from '../env.ts';
import { isSameSecret } from '../security.ts';
import { type RelayStatus, readBoiler, readState, writeState } from '../storage.ts';
import { notifyAll } from '../telegram/live-card.ts';
import { formatDuration, formatTime, MINUTE, now } from '../time.ts';
import { addBoilerTime, deleteOutage, endOutage, findOpenOutage, recordOutage } from './outages.ts';

interface Heartbeat {
  key: string;
  /** Seconds since the relay started. */
  uptime?: number;
  output?: boolean;
  temperature?: number;
  rssi?: number;
  /** Why the relay last started. 1 is a power-on; other values mean a restart. */
  resetReason?: number;
}

export async function handleHeartbeat(request: Request, env: Env): Promise<Response> {
  const heartbeat = await request.json<Heartbeat>().catch(() => null);
  if (!heartbeat) return new Response('Bad request', { status: 400 });
  if (!(await isSameSecret(heartbeat.key, env.RELAY_KEY))) {
    return new Response('Forbidden', { status: 403 });
  }

  const at = now();
  const previous = await readState(env, 'relay');
  let powerSince = previous?.powerSince ?? at;
  let notice: string | null = null;

  if (previous?.output && at - previous.lastSeen <= OFFLINE_AFTER) {
    await addBoilerTime(env, at, at - previous.lastSeen);
  }
  if (previous && !previous.online) {
    const recovery = await handleRecovery(env, heartbeat, at);
    powerSince = recovery?.powerSince ?? powerSince;
    notice = recovery?.notice ?? null;
  } else if (previous && hasMissedOutage(heartbeat, previous, at)) {
    powerSince = Math.max(at - (heartbeat.uptime ?? 0), previous.lastSeen);
    await recordOutage(env, { start: previous.lastSeen, end: powerSince });
  }

  await writeState(env, 'relay', {
    online: true,
    lastSeen: at,
    powerSince,
    output: Boolean(heartbeat.output),
    temperature: heartbeat.temperature ?? null,
    rssi: heartbeat.rssi ?? null,
  });
  if (notice) await notifyAll(env, notice);

  const boiler = await readBoiler(env);
  if (boiler.override && !activeOverride(boiler, at)) {
    boiler.override = null;
    await writeState(env, 'boiler', boiler);
  }
  return Response.json({
    schedule: effectiveSchedule(boiler, await readState(env, 'plan'), at),
    override: boiler.override && { on: boiler.override.on, until: boiler.override.until },
  });
}

/** The power went and came back between two heartbeats, too fast to be noticed live. */
function hasMissedOutage(
  { uptime, resetReason }: Heartbeat,
  previous: RelayStatus,
  at: number,
): boolean {
  const restarted = uptime !== undefined && uptime < at - previous.lastSeen;
  return restarted && (resetReason === undefined || resetReason === 1);
}

/** The relay is back after an outage. Its uptime tells what really happened. */
async function handleRecovery(
  env: Env,
  { uptime }: Heartbeat,
  at: number,
): Promise<{ notice: string; powerSince?: number } | null> {
  const outage = await findOpenOutage(env);
  if (!outage) return null;

  const silence = at - outage.start;
  if (uptime !== undefined && uptime > silence - MINUTE) {
    await deleteOutage(env, outage.id);
    return {
      notice: `✅ Хибна тривога: світло не зникало. Реле ~${formatDuration(silence)} не мало зв'язку з інтернетом (Wi-Fi або провайдер). Запис про відключення прибрано.`,
    };
  }

  const powerSince = uptime !== undefined && uptime < silence ? at - uptime : at;
  await endOutage(env, outage.id, powerSince);
  let notice = `🟢 Світло є (${formatTime(powerSince)}). Не було ${formatDuration(powerSince - outage.start)}.`;

  const boiler = await readBoiler(env);
  const until = activeOverride(boiler, at) ? null : catchUpUntil(boiler.schedule, outage.start, at);
  if (until) {
    await writeState(env, 'boiler', { ...boiler, override: { on: true, until, catchUp: true } });
    notice += `\n🔥 Відключення з'їло нагрів бойлера — догріваю до ${formatTime(until)}.`;
  }
  return { notice, powerSince };
}
