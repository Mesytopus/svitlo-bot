// The operator's published outage schedule. Pure functions, no I/O.
import { DAY, dayKey, formatMinutes, HALF_HOUR, utcOffset } from '../time.ts';

export interface OutagePlan {
  /** By day (YYYY-MM-DD): 48 half-hours, '0' means power, anything else is a planned cut. */
  days: Record<string, string>;
  group: string;
  fetchedAt: number;
  /** When the source last checked the operator's site, ISO 8601. */
  checkedAt?: string;
}

export interface Period {
  start: number;
  end: number;
}

export const HALF_HOURS_IN_DAY = 48;

/** Two days ahead is as far as the operator ever publishes. */
const LOOKAHEAD = 2 * HALF_HOURS_IN_DAY;

export const isPowerOn = (day: string, halfHour: number) => day[halfHour] === '0';

/** True during a planned cut, null when nothing is published for that time. */
export function isPlannedOff(
  plan: OutagePlan | null,
  timestamp: number,
  offset = utcOffset(timestamp),
): boolean | null {
  const day = plan?.days[dayKey(timestamp, offset)];
  if (!day) return null;
  return !isPowerOn(day, Math.floor(((timestamp + offset) % DAY) / HALF_HOUR));
}

export function halfHourStart(timestamp: number, offset = utcOffset(timestamp)): number {
  return timestamp - ((timestamp + offset) % HALF_HOUR);
}

/** When the planned cut that covers this moment ends. */
export function plannedCutEnd(plan: OutagePlan | null, timestamp: number): number {
  const offset = utcOffset(timestamp);
  let end = halfHourStart(timestamp, offset);
  for (let i = 0; i < LOOKAHEAD && isPlannedOff(plan, end, offset); i++) end += HALF_HOUR;
  return end;
}

/** The next planned cut after the current half-hour, or null if none is published. */
export function nextPlannedCut(plan: OutagePlan | null, timestamp: number): Period | null {
  const offset = utcOffset(timestamp);
  let start = halfHourStart(timestamp, offset);
  let wasOff = isPlannedOff(plan, start, offset);
  for (let i = 0; i < LOOKAHEAD; i++) {
    start += HALF_HOUR;
    const isOff = isPlannedOff(plan, start, offset);
    if (isOff === null) return null;
    if (isOff && wasOff === false) return { start, end: plannedCutEnd(plan, start) };
    wasOff = isOff;
  }
  return null;
}

/** Splits a day into runs of power and no power, in half-hours from midnight. */
export function dayRuns(day: string): { start: number; end: number; on: boolean }[] {
  const runs: { start: number; end: number; on: boolean }[] = [];
  for (let i = 0; i < HALF_HOURS_IN_DAY; i++) {
    const on = isPowerOn(day, i);
    const last = runs.at(-1);
    if (last?.on === on) last.end = i + 1;
    else runs.push({ start: i, end: i + 1, on });
  }
  return runs;
}

/** немає 16:00–20:00 */
export function describeDay(day: string): string {
  const cuts = dayRuns(day).filter((run) => !run.on);
  if (!cuts.length) return 'без відключень';
  const times = cuts.map(
    ({ start, end }) => `${formatMinutes(start * 30)}–${formatMinutes(end * 30)}`,
  );
  return `немає ${times.join(', ')}`;
}
