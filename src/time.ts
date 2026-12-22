// Timestamps are unix seconds. Everything shown to people is in the home time zone.
import { TIME_ZONE } from './config.ts';

export const MINUTE = 60;
export const HALF_HOUR = 30 * MINUTE;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const now = () => Math.floor(Date.now() / 1000);

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

type PartName = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second';

export function localParts(timestamp: number): Record<PartName, string> {
  const parts = formatter.formatToParts(timestamp * 1000).map(({ type, value }) => [type, value]);
  return Object.fromEntries(parts);
}

/** Seconds to add to UTC to get local time. */
export function utcOffset(timestamp: number): number {
  const { year, month, day, hour, minute, second } = localParts(timestamp);
  return Date.UTC(+year, +month - 1, +day, +hour, +minute, +second) / 1000 - timestamp;
}

export const secondsIntoDay = (timestamp: number, offset = utcOffset(timestamp)) =>
  (timestamp + offset) % DAY;

export const startOfDay = (timestamp: number, offset = utcOffset(timestamp)) =>
  timestamp - secondsIntoDay(timestamp, offset);

/** 2026-12-22 */
export function dayKey(timestamp: number, offset = utcOffset(timestamp)): string {
  return new Date((timestamp + offset) * 1000).toISOString().slice(0, 10);
}

/** 16:00 */
export function formatTime(timestamp: number): string {
  const { hour, minute } = localParts(timestamp);
  return `${hour}:${minute}`;
}

/** 16:00 today, 22.12 16:00 on any other day. */
export function formatMoment(timestamp: number): string {
  if (dayKey(timestamp) === dayKey(now())) return formatTime(timestamp);
  const { day, month } = localParts(timestamp);
  return `${day}.${month} ${formatTime(timestamp)}`;
}

/** Minutes from midnight as 16:00. */
export function formatMinutes(minutes: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** 4 год 56 хв */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total > 0 && total < MINUTE) return 'менше 1 хв';
  const hours = Math.floor(total / HOUR);
  const minutes = Math.floor((total % HOUR) / MINUTE);
  if (!hours) return `${minutes} хв`;
  return minutes ? `${hours} год ${minutes} хв` : `${hours} год`;
}
