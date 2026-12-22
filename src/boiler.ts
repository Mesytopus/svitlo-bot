// When the boiler should heat: the daily schedule, adjusted around power cuts. Pure functions.
import { isPlannedOff, type OutagePlan, type Period } from './power/plan.ts';
import {
  DAY,
  formatMinutes,
  formatTime,
  HOUR,
  MINUTE,
  secondsIntoDay,
  startOfDay,
  utcOffset,
} from './time.ts';

/** Start and end in minutes from midnight. A window can cross midnight. */
export type DailyWindow = [start: number, end: number];

export interface Override {
  on: boolean;
  until: number;
  /** Set by the bot itself, to make up for heating lost to a power cut. */
  catchUp?: boolean;
}

export interface BoilerSettings {
  schedule: DailyWindow[];
  override: Override | null;
}

/** A full tank takes about three hours, so there is no point in making up for more. */
const FULL_HEAT = 3 * HOUR;

/** Catching up for less than this is not worth it. */
const MIN_CATCH_UP = 30 * MINUTE;

/** How long before its window the boiler may start heating. */
const MAX_HEAD_START = 8 * HOUR;

/** Heating is planned in steps of ten minutes. */
const STEP = 10 * MINUTE;
const STEPS_IN_DAY = DAY / STEP;

/** End time of an override that stays until someone changes it. */
export const UNTIL_CHANGED = Date.UTC(2100, 0, 1) / 1000;

export type BoilerMode = 'on' | 'off' | 'auto';

/** Switches the boiler by hand. "On" lasts two hours by default, "off" lasts until changed. */
export function setBoilerMode(
  settings: BoilerSettings,
  mode: BoilerMode,
  hours: number,
  at: number,
): BoilerSettings {
  if (mode === 'auto') return { ...settings, override: null };
  if (mode === 'on') {
    const duration = Math.min(Math.max(hours || 2, 0.25), 24) * HOUR;
    return { ...settings, override: { on: true, until: at + Math.round(duration) } };
  }
  const until = hours > 0 ? at + Math.round(hours * HOUR) : UNTIL_CHANGED;
  return { ...settings, override: { on: false, until } };
}

export const activeOverride = ({ override }: BoilerSettings, at: number) =>
  override && override.until > at ? override : null;

export function isScheduled(schedule: DailyWindow[], minute: number): boolean {
  return schedule.some(([start, end]) =>
    start <= end ? minute >= start && minute < end : minute >= start || minute < end,
  );
}

/** Heating windows that are open now or start within about a day, as timestamps. */
function upcomingWindows(schedule: DailyWindow[], at: number): Period[] {
  const today = startOfDay(at);
  const windows: Period[] = [];
  for (const [from, to] of schedule) {
    const length = ((to - from + 1440) % 1440 || 1440) * MINUTE;
    for (const day of [-1, 0, 1]) {
      const start = today + day * DAY + from * MINUTE;
      const end = start + length;
      if (end > at && end <= at + 25 * HOUR) windows.push({ start, end });
    }
  }
  return windows;
}

const heatNeeded = ({ start, end }: Period) => Math.min(end - start, FULL_HEAT);

/**
 * Extra heating before a window that planned cuts will shorten.
 * Returns the start of every ten-minute step.
 */
export function extraHeating(
  { schedule }: BoilerSettings,
  plan: OutagePlan | null,
  at: number,
): number[] {
  if (!plan) return [];
  const offset = utcOffset(at);
  const steps: number[] = [];
  for (const window of upcomingWindows(schedule, at)) {
    let missing = heatNeeded(window);
    for (let step = window.start; step < window.end; step += STEP) {
      if (isPlannedOff(plan, step, offset) !== true) missing -= STEP;
    }
    const earliest = window.start - MAX_HEAD_START;
    for (let step = window.start - STEP; step >= earliest && missing > 0; step -= STEP) {
      if (isPlannedOff(plan, step, offset) !== false) continue;
      steps.push(step);
      missing -= STEP;
    }
  }
  return steps.filter((step) => step + STEP > at && step < at + DAY).sort((a, b) => a - b);
}

/** The daily schedule plus extra heating: what the relay should follow today. */
export function effectiveSchedule(
  settings: BoilerSettings,
  plan: OutagePlan | null,
  at: number,
): DailyWindow[] {
  const extra = extraHeating(settings, plan, at);
  if (!extra.length) return settings.schedule;

  const offset = utcOffset(at);
  const heating = Array.from({ length: STEPS_IN_DAY }, (_, i) =>
    isScheduled(settings.schedule, i * (STEP / MINUTE)),
  );
  for (const step of extra) heating[Math.floor(secondsIntoDay(step, offset) / STEP)] = true;

  const windows: DailyWindow[] = [];
  heating.forEach((on, i) => {
    if (!on) return;
    const start = i * (STEP / MINUTE);
    const end = start + STEP / MINUTE;
    const last = windows.at(-1);
    if (last?.[1] === start) last[1] = end;
    else windows.push([start, end]);
  });
  return windows;
}

/** How long to keep heating after an unplanned cut ate into a window, or null if no need. */
export function catchUpUntil(
  schedule: DailyWindow[],
  outageStart: number,
  at: number,
): number | null {
  let until: number | null = null;
  for (const window of upcomingWindows(schedule, at)) {
    if (window.start > at) continue;
    const heatedBefore = Math.max(0, Math.min(outageStart, window.end) - window.start);
    const missing = heatNeeded(window) - heatedBefore - (window.end - at);
    if (missing >= MIN_CATCH_UP) {
      until = Math.max(until ?? 0, window.end + Math.min(FULL_HEAT, missing));
    }
  }
  return until;
}

/** Reads windows like 23:00-07:00. Returns null if any of them is wrong. */
export function parseSchedule(args: string[]): DailyWindow[] | null {
  const windows: DailyWindow[] = [];
  for (const arg of args) {
    const match = arg.match(/^([01]?\d|2[0-3]):([0-5]\d)-([01]?\d|2[0-3]):([0-5]\d)$/);
    if (!match) return null;
    const [fromHour, fromMinute, toHour, toMinute] = match.slice(1).map(Number);
    const start = fromHour * 60 + fromMinute;
    const end = toHour * 60 + toMinute;
    if (start === end) return null;
    windows.push([start, end]);
  }
  return windows;
}

export function formatSchedule(schedule: DailyWindow[]): string {
  if (!schedule.length) return 'порожній (лише вручну)';
  return schedule.map(([start, end]) => `${formatMinutes(start)}–${formatMinutes(end)}`).join(', ');
}

/** Joins ten-minute steps into ranges: 13:00–16:00 */
export function formatSteps(steps: number[]): string {
  const ranges: Period[] = [];
  for (const step of steps) {
    const last = ranges.at(-1);
    if (last && step <= last.end) last.end = Math.max(last.end, step + STEP);
    else ranges.push({ start: step, end: step + STEP });
  }
  return ranges.map(({ start, end }) => `${formatTime(start)}–${formatTime(end)}`).join(', ');
}

/** What the schedule does next: "За розкладом до 07:00, знову з 16:00" */
export function describeNextChange(schedule: DailyWindow[], at: number): string {
  const minute = Math.floor(secondsIntoDay(at) / MINUTE);
  const isOn = isScheduled(schedule, minute);
  const changes: string[] = [];
  let state = isOn;
  for (let ahead = 1; ahead <= 1440 && changes.length < 2; ahead++) {
    const next = isScheduled(schedule, (minute + ahead) % 1440);
    if (next === state) continue;
    changes.push(formatMinutes((minute + ahead) % 1440));
    state = next;
  }
  const [first, second] = changes;
  if (!first) return isOn ? 'За розкладом увімкнений цілодобово' : 'За розкладом вимкнений';
  if (isOn) return `За розкладом до ${first}${second ? `, знову з ${second}` : ''}`;
  return `За розкладом увімкнеться о ${first}${second ? ` (до ${second})` : ''}`;
}
