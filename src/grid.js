// Runs every minute: loads the outage schedule, warns ahead, notices when the power goes off.
import { DEFAULT_QUEUE, GPV_URL, OFFLINE_AFTER } from './config.js';
import { getCfg, getKV, setKV } from './db.js';
import { notify, updateLive } from './live.js';
import { blockEnd, blocksText, extras, plannedOff, rangesText } from './schedule.js';
import { dayKey, hm, now, tzOffset } from './time.js';

export async function refreshGpv(env, force) {
  const t = now();
  const g = (await getKV(env, 'gpv')) || { days: {}, fetchedAt: 0 };
  if (!force && t - g.fetchedAt < 600) return g;
  const queue = (await getKV(env, 'queue')) || DEFAULT_QUEUE;
  let data;
  try {
    const r = await fetch(GPV_URL, { cf: { cacheTtl: 60 } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    data = await r.json();
  } catch (e) {
    g.fetchedAt = t;
    g.error = String(e.message || e);
    await setKV(env, 'gpv', g);
    return g;
  }
  const today = dayKey(t);
  const changes = [];
  for (const [day, qs] of Object.entries(data.days || {})) {
    const str = qs && qs[queue];
    if (typeof str !== 'string' || str.length !== 48) continue;
    if (day >= today && g.days[day] !== str && (g.days[day] !== undefined || day > today)) changes.push(day);
    g.days[day] = str;
  }
  const keep = dayKey(t - 35 * 86400);
  for (const d of Object.keys(g.days)) if (d < keep) delete g.days[d];
  g.fetchedAt = t;
  g.checkedAt = data.checkedAt || null;
  g.queue = queue;
  delete g.error;
  await setKV(env, 'gpv', g);
  if (changes.length) {
    const ex = extras(await getCfg(env), g, t);
    for (const d of changes) {
      const xs = ex.filter((x) => dayKey(x) === d);
      await notify(
        env,
        `📅 Графік на ${d.slice(8, 10)}.${d.slice(5, 7)} (черга ${queue}): ${blocksText(g.days[d])}${xs.length ? `\n♨️ Бойлер додатково гріє ${rangesText(xs)} — щоб встигнути до відключення` : ''}`,
        true,
      );
    }
  }
  return g;
}

export async function warnAhead(env, g) {
  const t = now();
  if (!g || !g.days || plannedOff(g, t) !== false) return;
  const s = t - ((t + tzOffset(t)) % 1800) + 1800;
  if (s - t > 30 * 60 || plannedOff(g, s) !== true) return;
  if ((await getKV(env, 'warned')) === s) return;
  await setKV(env, 'warned', s);
  await notify(
    env,
    `⏰ О ${hm(s)} за графіком вимкнуть світло (черга ${g.queue || DEFAULT_QUEUE}), до ~${hm(blockEnd(g, s))}`,
    true,
  );
}

export async function watchdog(env) {
  const g = await refreshGpv(env);
  await warnAhead(env, g);
  await checkOffline(env, g);
  await updateLive(env, g);
}

export async function checkOffline(env, g) {
  const dev = await getKV(env, 'dev');
  if (!dev || !dev.last_seen) return;
  if (dev.online !== false && now() - dev.last_seen > OFFLINE_AFTER) {
    dev.online = false;
    await setKV(env, 'dev', dev);
    await env.DB.prepare('INSERT INTO outages (start) VALUES (?)').bind(dev.last_seen).run();
    const t0 = dev.last_seen + 60;
    const p0 = plannedOff(g, t0),
      p1 = plannedOff(g, t0 + 900);
    let tag = '';
    if (p0 === true || p1 === true)
      tag = ` — за графіком (черга ${g.queue || DEFAULT_QUEUE}, до ~${hm(blockEnd(g, p0 === true ? t0 : t0 + 900))})`;
    else if (p0 === false) tag = ' — ⚠️ позапланово, за графіком світло мало бути';
    await notify(env, `🔴 Світло зникло ~${hm(dev.last_seen)}${tag}`);
  }
}
