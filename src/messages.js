// Text the bot shows: power status, boiler status, statistics.
import { DEFAULT_QUEUE, OFFLINE_AFTER } from './config.js';
import { getKV } from './db.js';
import {
  blocksText,
  curEnd,
  effSched,
  extras,
  nextChanges,
  nextOff,
  offAt,
  plannedOff,
  rangesText,
  schedText,
} from './schedule.js';
import { dayKey, dur, hm, lday, now, tzOffset, whenText } from './time.js';

export async function stats(env, from, title) {
  const t = now();
  const { results } = await env.DB.prepare('SELECT start, end FROM outages WHERE COALESCE(end, ?) > ?')
    .bind(t, from)
    .all();
  const g = await getKV(env, 'gpv');
  let cnt = 0,
    short = 0,
    total = 0,
    longest = 0,
    plan = 0,
    unplan = 0;
  for (const r of results) {
    const s = Math.max(r.start, from),
      e = Math.min(r.end ?? t, t);
    if (e > s) {
      cnt++;
      if (r.end && r.end - r.start < OFFLINE_AFTER) short++;
      total += e - s;
      longest = Math.max(longest, e - s);
      let x = s;
      while (x < e) {
        const nb = Math.min(e, x - ((x + tzOffset(x)) % 1800) + 1800);
        const p = plannedOff(g, x);
        if (p === true) plan += nb - x;
        else if (p === false) unplan += nb - x;
        x = nb;
      }
    }
  }
  const b = await env.DB.prepare('SELECT COALESCE(SUM(on_sec), 0) AS s FROM boiler WHERE day >= ?')
    .bind(dayKey(from))
    .first();
  return `📊 ${title}\nВідключень: ${cnt}${short ? ` (коротких, до 3 хв: ${short})` : ''}\nБез світла: ${dur(total)}\nНайдовше: ${dur(longest)}${plan + unplan ? `\n  за графіком: ${dur(plan)}, позапланово: ${dur(unplan)}` : ''}\nБойлер (реле увімкнене): ${dur(b.s)}`;
}

export function timeline(str, t, off, iv) {
  const mid = t - lday(t, off);
  const G = (x, y) => (x && y ? '█' : x ? '▌' : y ? '▐' : '░');
  const lit = (a, e) => {
    let o = 0;
    for (const [x, y] of iv) o += Math.max(0, Math.min(y, e) - Math.max(x, a));
    return !(o >= 300 || (e - a < 300 && o > 0));
  };
  let plan = '',
    fact = '';
  for (let h = 0; h < 24; h++) {
    plan += G(str[2 * h] === '0', str[2 * h + 1] === '0');
    const a = mid + h * 3600,
      b = a + 1800;
    if (a < t) {
      const l1 = lit(a, Math.min(b, t));
      fact += b < t ? G(l1, lit(b, Math.min(b + 1800, t))) : l1 ? '█' : '░';
    }
  }
  const pos = 7 + Math.floor(lday(t, off) / 3600);
  return `       00    06    12    18\nПлан   ${plan}\nФакт   ${fact}\n${pos > 25 ? ' '.repeat(pos - 6) + hm(t) + ' ▲' : ' '.repeat(pos) + '▲ ' + hm(t)}\n█ є світло · ░ немає`;
}

export async function todayOut(env, t) {
  const mid = t - lday(t, tzOffset(t));
  const { results } = await env.DB.prepare('SELECT start, end FROM outages WHERE COALESCE(end, ?) > ?')
    .bind(t, mid)
    .all();
  let s = 0;
  const iv = [];
  for (const r of results) {
    const a = Math.max(r.start, mid),
      b = Math.min(r.end ?? t, t);
    if (b > a) {
      s += b - a;
      iv.push([a, b]);
    }
  }
  return [s, results.length, iv];
}

export async function lightBlock(env, dev, g, t, chart) {
  const off = tzOffset(t);
  const L = [];
  const p = g && g.days ? offAt(g, t, off) : null;
  if (dev.online === false) {
    L.push(`🔴 <b>Світла немає ${dur(t - dev.last_seen)}</b> (з ~${whenText(dev.last_seen)})`);
    if (p === true) {
      const e = curEnd(g, t, off);
      L.push(`За графіком світло з ${hm(e)} (через ${dur(e - t)})`);
    } else if (p === false) L.push('⚠️ Позапланово: за графіком світло мало бути');
  } else if (dev.last_seen) {
    const since = dev.light_since || dev.last_seen;
    L.push(`🟢 <b>Світло є ${dur(t - since)}</b> (з ${whenText(since)})`);
    if (p === true) L.push(`⚠️ За графіком зараз відключення до ${hm(curEnd(g, t, off))}, але світло є`);
  } else L.push('❔ Shelly ще не виходив на звʼязок');
  const [sec, cnt, iv] = await todayOut(env, t);
  const td = g && g.days && g.days[dayKey(t)];
  if (td) {
    if (!chart) {
      L.push('');
      L.push(`📅 Черга ${g.queue || DEFAULT_QUEUE}, сьогодні:`);
      L.push(`<pre>${timeline(td, t, off, iv)}</pre>`);
    }
    const n = nextOff(g, t, off);
    L.push(
      n
        ? `Наступне відключення: ${hm(n[0])}–${hm(n[1])}${dayKey(n[0]) !== dayKey(t) ? ' (завтра)' : ''}, через ${dur(n[0] - t)}`
        : 'Відключень за графіком попереду не видно',
    );
    const tm = g.days[dayKey(t + 86400)];
    if (tm && !chart) L.push(`Завтра: ${blocksText(tm)}`);
    if (g.checkedAt && Date.parse(g.checkedAt) / 1000 < t - 7200)
      L.push('⚠️ Дані графіка ДТЕК давно не оновлювались');
  } else L.push('📅 Графік ДТЕК на сьогодні ще не завантажено');
  L.push(`Сьогодні без світла: ${cnt ? `${dur(sec)}, відключень: ${cnt}` : 'жодного разу'}`);
  return L.join('\n');
}

export function boilerBlock(dev, cfg, t, g, full) {
  const L = [
    `♨️ <b>Бойлер: ${dev.online === false ? 'без світла' : dev.output ? 'живлення увімкнене' : 'живлення вимкнене'}</b>`,
  ];
  if (cfg.ovr && cfg.ovr.until > t)
    L.push(
      cfg.ovr.auto
        ? `Догрів після відключення до ${whenText(cfg.ovr.until)}`
        : cfg.ovr.on
          ? `Увімкнено вручну до ${whenText(cfg.ovr.until)}`
          : cfg.ovr.until - t < 300 * 86400
            ? `Вимкнено вручну до ${whenText(cfg.ovr.until)}`
            : 'Вимкнено вручну, доки не натиснете «За розкладом»',
    );
  else L.push(nextChanges(effSched(cfg, g, t), t));
  const ex = extras(cfg, g, t);
  if (ex.length) L.push(`⚡ Через графік ДТЕК додатково: ${rangesText(ex)}`);
  if (full !== false) L.push(`Розклад: ${schedText(cfg.sched)}`);
  const tech = [];
  if (dev.temp != null) tech.push(`реле ${dev.temp.toFixed(1)} °C`);
  if (dev.rssi != null) tech.push(`Wi-Fi ${dev.rssi} dBm`);
  if (tech.length && dev.online !== false) L.push(`<i>${tech.join(' · ')}</i>`);
  return L.join('\n');
}

export const upd = (t) => `\n<i>Оновлено о ${hm(t)}</i>`;

export async function liveText(env, dev, cfg, g, t) {
  return (await lightBlock(env, dev, g, t)) + '\n\n' + boilerBlock(dev, cfg, t, g, false) + upd(t);
}

export async function statsFor(env, k) {
  const t = now();
  if (k === 'w') return stats(env, t - 7 * 86400, 'За 7 днів');
  if (k === 'm') return stats(env, t - 30 * 86400, 'За 30 днів');
  return stats(env, t - ((t + tzOffset(t)) % 86400), 'Сьогодні');
}

export async function liveCaption(env, dev, cfg, g, t) {
  return (await lightBlock(env, dev, g, t, true)) + '\n\n' + boilerBlock(dev, cfg, t, g, false) + upd(t);
}
