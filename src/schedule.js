// Pure schedule maths: planned outages (48 half-hours a day) and when the boiler should heat.
import { dayKey, hm, lday, mm, tzOffset } from './time.js';

export function inSched(sched, m) {
  for (const [s, e] of sched) if (s <= e ? m >= s && m < e : m >= s || m < e) return true;
  return false;
}

export const STEP = 600;

export function offAt(g, x, off) {
  if (!g || !g.days) return null;
  const l = x + off;
  const str = g.days[new Date(Math.floor(l / 86400) * 86400000).toISOString().slice(0, 10)];
  if (!str) return null;
  return str[Math.floor((((l % 86400) + 86400) % 86400) / 1800)] !== '0';
}

export function winInst(sched, t) {
  const off = tzOffset(t);
  const day0 = t - ((t + off) % 86400);
  const out = [];
  for (const [s, e] of sched)
    for (const d of [-1, 0, 1]) {
      const S = day0 + d * 86400 + s * 60;
      const E = S + ((e - s + 1440) % 1440 || 1440) * 60;
      if (E > t && E <= t + 90000) out.push({ S, E, need: Math.min(E - S, 10800) });
    }
  return out;
}

export function extras(cfg, g, t) {
  const out = [];
  if (!g || !g.days) return out;
  const off = tzOffset(t);
  for (const w of winInst(cfg.sched, t)) {
    let need = w.need;
    for (let x = w.S; x < w.E; x += STEP) if (offAt(g, x, off) !== true) need -= STEP;
    for (let x = w.S - STEP; x >= w.S - 8 * 3600 && need > 0; x -= STEP)
      if (offAt(g, x, off) === false) {
        out.push(x);
        need -= STEP;
      }
  }
  return out.filter((x) => x + STEP > t && x < t + 86400).sort((a, b) => a - b);
}

export function rangesText(xs) {
  const r = [];
  for (const x of xs) {
    const last = r[r.length - 1];
    if (last && last[1] === x) last[1] = x + STEP;
    else if (!last || last[1] < x) r.push([x, x + STEP]);
  }
  return r.map(([a, b]) => `${hm(a)}–${hm(b)}`).join(', ');
}

export function effSched(cfg, g, t) {
  const ex = extras(cfg, g, t);
  if (!ex.length) return cfg.sched;
  const off = tzOffset(t);
  const mk = new Array(144).fill(false);
  for (let i = 0; i < 144; i++) mk[i] = inSched(cfg.sched, i * 10);
  for (const x of ex) mk[Math.floor(((((x + off) % 86400) + 86400) % 86400) / 600)] = true;
  const out = [];
  let a = -1;
  for (let i = 0; i <= 144; i++) {
    const on = i < 144 && mk[i];
    if (on && a < 0) a = i;
    if (!on && a >= 0) {
      out.push([a * 10, i * 10]);
      a = -1;
    }
  }
  return out;
}

export function offBlocks(str) {
  const out = [];
  let s = -1;
  for (let i = 0; i <= 48; i++) {
    const off = i < 48 && str[i] !== '0';
    if (off && s < 0) s = i;
    if (!off && s >= 0) {
      out.push([s, i]);
      s = -1;
    }
  }
  return out;
}

export function blocksText(str) {
  const b = offBlocks(str);
  return b.length ? 'немає ' + b.map(([a, c]) => `${mm(a * 30)}–${mm(c * 30)}`).join(', ') : 'без відключень';
}

export function plannedOff(g, ts) {
  const str = g && g.days && g.days[dayKey(ts)];
  if (!str) return null;
  return str[Math.floor(((ts + tzOffset(ts)) % 86400) / 1800)] !== '0';
}

export function blockEnd(g, ts) {
  let x = ts - ((ts + tzOffset(ts)) % 1800);
  for (let i = 0; i < 96 && plannedOff(g, x) === true; i++) x += 1800;
  return x;
}

export function schedText(sched) {
  return sched.length ? sched.map(([s, e]) => `${mm(s)}–${mm(e)}`).join(', ') : 'порожній (лише вручну)';
}

export function parseSched(args) {
  const out = [];
  for (const a of args) {
    const m = a.match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const s = +m[1] * 60 + +m[2],
      e = +m[3] * 60 + +m[4];
    if (+m[1] > 23 || +m[3] > 23 || +m[2] > 59 || +m[4] > 59 || s === e) return null;
    out.push([s, e]);
  }
  return out;
}

export function curEnd(g, t, off) {
  let e = t - ((t + off) % 1800);
  for (let i = 0; i < 96 && offAt(g, e, off) === true; i++) e += 1800;
  return e;
}

export function nextOff(g, t, off) {
  let x = t - ((t + off) % 1800) + 1800;
  let prev = offAt(g, x - 1800, off);
  for (let i = 0; i < 96; i++, x += 1800) {
    const p = offAt(g, x, off);
    if (p === null) return null;
    if (p && prev === false) return [x, curEnd(g, x, off)];
    prev = p;
  }
  return null;
}

export function nextChanges(E, t) {
  const off = tzOffset(t);
  const m0 = Math.floor(lday(t, off) / 60);
  const cur = inSched(E, m0);
  const ch = [];
  let v = cur;
  for (let k = 1; k <= 1440 && ch.length < 2; k++) {
    const s = inSched(E, (m0 + k) % 1440);
    if (s !== v) {
      ch.push(t - (lday(t, off) % 60) + k * 60);
      v = s;
    }
  }
  if (!ch.length) return cur ? 'За розкладом увімкнений цілодобово' : 'За розкладом вимкнений';
  return cur
    ? `За розкладом до ${hm(ch[0])}${ch[1] ? `, знову з ${hm(ch[1])}` : ''}`
    : `За розкладом увімкнеться о ${hm(ch[0])}${ch[1] ? ` (до ${hm(ch[1])})` : ''}`;
}
