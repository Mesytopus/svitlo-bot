// Time helpers. Timestamps are unix seconds; everything shown to people is in the home time zone.
import { TZ } from './config.js';

export const now = () => Math.floor(Date.now() / 1000);

export const FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function parts(ts) {
  const p = FMT.formatToParts(new Date(ts * 1000));
  const o = {};
  for (const x of p) o[x.type] = x.value;
  if (o.hour === '24') o.hour = '00';
  return o;
}

export function tzOffset(ts) {
  const o = parts(ts);
  return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute, +o.second) / 1000 - ts;
}

export const hm = (ts) => {
  const o = parts(ts);
  return `${o.hour}:${o.minute}`;
};

export const dayKey = (ts) => {
  const o = parts(ts);
  return `${o.year}-${o.month}-${o.day}`;
};

export const whenText = (ts) => {
  const o = parts(ts);
  return dayKey(ts) === dayKey(now()) ? `${o.hour}:${o.minute}` : `${o.day}.${o.month} ${o.hour}:${o.minute}`;
};

export function dur(s) {
  s = Math.max(0, Math.round(s));
  if (s > 0 && s < 60) return 'менше 1 хв';
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60);
  return h ? (m ? `${h} год ${m} хв` : `${h} год`) : `${m} хв`;
}

export const mm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export const lday = (x, off) => Math.floor((((x + off) % 86400) + 86400) % 86400);
