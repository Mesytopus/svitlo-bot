// Runs every minute: loads the outage plan, warns ahead, notices when the power goes off.
import { extraHeating, formatSteps } from '../boiler.ts';
import { DEFAULT_GROUP, OFFLINE_AFTER, PLAN_URL } from '../config.ts';
import type { Env } from '../env.ts';
import { readBoiler, readState, writeState } from '../storage.ts';
import { notifyAll, refreshLiveCards } from '../telegram/live-card.ts';
import { DAY, dayKey, formatTime, HALF_HOUR, MINUTE, now } from '../time.ts';
import { startOutage } from './outages.ts';
import {
  describeDay,
  HALF_HOURS_IN_DAY,
  halfHourStart,
  isPlannedOff,
  type OutagePlan,
  plannedCutEnd,
} from './plan.ts';

const PLAN_MAX_AGE = 10 * MINUTE;

/** Statistics go back 30 days, so older plans can go. */
const PLAN_HISTORY = 35 * DAY;

interface PublishedPlan {
  checkedAt?: string;
  days?: Record<string, Record<string, string>>;
}

export async function runWatchdog(env: Env): Promise<void> {
  const plan = await refreshPlan(env);
  await warnAhead(env, plan);
  await detectOutage(env, plan);
  await refreshLiveCards(env);
}

export async function refreshPlan(env: Env): Promise<OutagePlan> {
  const at = now();
  const group = (await readState(env, 'group')) ?? DEFAULT_GROUP;
  const saved = await readState(env, 'plan');
  const plan: OutagePlan = saved?.group === group ? saved : { days: {}, group, fetchedAt: 0 };
  if (at - plan.fetchedAt < PLAN_MAX_AGE) return plan;

  plan.fetchedAt = at;
  const published = await fetchPlan();
  if (!published) {
    await writeState(env, 'plan', plan);
    return plan;
  }

  const today = dayKey(at);
  const changedDays: string[] = [];
  for (const [day, groups] of Object.entries(published.days ?? {})) {
    const next = groups?.[group];
    if (typeof next !== 'string' || next.length !== HALF_HOURS_IN_DAY) continue;
    const known = plan.days[day];
    const isNews = known === undefined ? day > today : day >= today && known !== next;
    if (isNews) changedDays.push(day);
    plan.days[day] = next;
  }
  const oldest = dayKey(at - PLAN_HISTORY);
  for (const day of Object.keys(plan.days)) if (day < oldest) delete plan.days[day];
  plan.checkedAt = published.checkedAt;
  await writeState(env, 'plan', plan);

  if (changedDays.length) await announceChanges(env, plan, changedDays, at);
  return plan;
}

async function fetchPlan(): Promise<PublishedPlan | null> {
  try {
    const response = await fetch(PLAN_URL, { cf: { cacheTtl: MINUTE } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    console.error('Could not load the outage plan:', error);
    return null;
  }
}

async function announceChanges(
  env: Env,
  plan: OutagePlan,
  days: string[],
  at: number,
): Promise<void> {
  const heating = extraHeating(await readBoiler(env), plan, at);
  for (const day of days) {
    const [, month, date] = day.split('-');
    const steps = heating.filter((step) => dayKey(step) === day);
    const boilerNote = steps.length
      ? `\n♨️ Бойлер додатково гріє ${formatSteps(steps)} — щоб встигнути до відключення`
      : '';
    await notifyAll(
      env,
      `📅 Графік на ${date}.${month} (черга ${plan.group}): ${describeDay(plan.days[day])}${boilerNote}`,
    );
  }
}

/** Warns once, up to half an hour before a planned cut. */
async function warnAhead(env: Env, plan: OutagePlan): Promise<void> {
  const at = now();
  const next = halfHourStart(at) + HALF_HOUR;
  if (isPlannedOff(plan, at) !== false || isPlannedOff(plan, next) !== true) return;
  if ((await readState(env, 'warnedAbout')) === next) return;
  await writeState(env, 'warnedAbout', next);
  await notifyAll(
    env,
    `⏰ О ${formatTime(next)} за графіком вимкнуть світло (черга ${plan.group}), до ~${formatTime(plannedCutEnd(plan, next))}`,
  );
}

/** No heartbeats for a while means the power is off. */
async function detectOutage(env: Env, plan: OutagePlan): Promise<void> {
  const relay = await readState(env, 'relay');
  if (!relay?.online || now() - relay.lastSeen <= OFFLINE_AFTER) return;
  await writeState(env, 'relay', { ...relay, online: false });
  await startOutage(env, relay.lastSeen);
  const reason = explainOutage(plan, relay.lastSeen + MINUTE);
  await notifyAll(env, `🔴 Світло зникло ~${formatTime(relay.lastSeen)}${reason}`);
}

function explainOutage(plan: OutagePlan, start: number): string {
  // Planned cuts often come a few minutes early, so look a little ahead too.
  const planned = [start, start + 15 * MINUTE].find((moment) => isPlannedOff(plan, moment));
  if (planned !== undefined) {
    return ` — за графіком (черга ${plan.group}, до ~${formatTime(plannedCutEnd(plan, planned))})`;
  }
  return isPlannedOff(plan, start) === false
    ? ' — ⚠️ позапланово, за графіком світло мало бути'
    : '';
}
