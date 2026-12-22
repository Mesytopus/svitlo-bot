// Heartbeat from the smart relay. Works out outages and answers with the boiler schedule.
import { OFFLINE_AFTER } from './config.js';
import { getCfg, getKV, setKV } from './db.js';
import { VIEW_CMDS } from './keyboards.js';
import { notify } from './live.js';
import { effSched, winInst } from './schedule.js';
import { setOwnerCommands, tg } from './telegram-api.js';
import { dayKey, dur, hm, now } from './time.js';

export async function heartbeat(req, env) {
  const body = await req.json().catch(() => ({}));
  if (!body.id) return new Response('bad request', { status: 400 });
  const devId = await getKV(env, 'devid');
  if (!devId) await setKV(env, 'devid', body.id);
  else if (devId !== body.id) return new Response('forbidden', { status: 403 });
  const t = now();
  const dev = (await getKV(env, 'dev')) || {};
  const cfg = await getCfg(env);
  const evs = [];
  if (dev.last_seen && dev.output && t - dev.last_seen <= OFFLINE_AFTER) {
    await env.DB.prepare(
      'INSERT INTO boiler (day, on_sec) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET on_sec = on_sec + excluded.on_sec',
    )
      .bind(dayKey(t), t - dev.last_seen)
      .run();
  }
  if (dev.online === false) {
    const o = await env.DB.prepare(
      'SELECT id, start FROM outages WHERE end IS NULL ORDER BY id DESC LIMIT 1',
    ).first();
    if (o && typeof body.up === 'number' && body.up > t - o.start - 60) {
      await env.DB.prepare('DELETE FROM outages WHERE id = ?').bind(o.id).run();
      evs.push(
        `✅ Хибна тривога: світло не зникало. Shelly ~${dur(t - o.start)} не мав зв'язку з інтернетом (Wi-Fi або провайдер). Запис про відключення прибрано.`,
      );
    } else if (o) {
      const back = typeof body.up === 'number' && body.up < t - o.start ? t - body.up : t;
      await env.DB.prepare('UPDATE outages SET end = ? WHERE id = ?').bind(back, o.id).run();
      let msg = `🟢 Світло є (${hm(back)}). Не було ${dur(back - o.start)}.`;
      if (!(cfg.ovr && cfg.ovr.until > t)) {
        let until = 0;
        for (const w of winInst(cfg.sched, t)) {
          if (w.S <= t && t < w.E) {
            const ext = Math.min(10800, w.need - Math.max(0, Math.min(o.start, w.E) - w.S) - (w.E - t));
            if (ext >= 1800) until = Math.max(until, w.E + ext);
          }
        }
        if (until) {
          cfg.ovr = { on: true, until, auto: true };
          await setKV(env, 'cfg', cfg);
          msg += `\n🔥 Відключення з'їло нагрів бойлера — догріваю до ${hm(until)}.`;
        }
      }
      evs.push(msg);
      dev.light_since = back;
    }
  } else if (
    dev.last_seen &&
    typeof body.up === 'number' &&
    body.up < t - dev.last_seen &&
    (body.rr == null || body.rr === 1)
  ) {
    const back = Math.max(t - body.up, dev.last_seen);
    await env.DB.prepare('INSERT INTO outages (start, end) VALUES (?, ?)').bind(dev.last_seen, back).run();
    dev.light_since = back;
  }
  Object.assign(dev, {
    last_seen: t,
    online: true,
    output: !!body.output,
    temp: typeof body.temp === 'number' ? body.temp : null,
    rssi: typeof body.rssi === 'number' ? body.rssi : null,
  });
  if (!dev.light_since) dev.light_since = t;
  await setKV(env, 'dev', dev);
  if (!(await getKV(env, 'origin'))) await setKV(env, 'origin', new URL(req.url).origin);
  for (const m of evs) await notify(env, m);
  if ((await getKV(env, 'hookv')) !== 3) {
    const whsec = await getKV(env, 'whsec');
    if (whsec) {
      await tg(env, 'setWebhook', {
        url: new URL(req.url).origin + '/tg',
        secret_token: whsec,
        allowed_updates: ['message', 'callback_query'],
      });
      const owner = await getKV(env, 'owner');
      if (owner) await setOwnerCommands(env, owner);
      else await tg(env, 'setMyCommands', { commands: VIEW_CMDS });
      await setKV(env, 'hookv', 3);
    }
  }
  if (cfg.ovr && cfg.ovr.until <= t) {
    cfg.ovr = null;
    await setKV(env, 'cfg', cfg);
  }
  return Response.json({ sched: effSched(cfg, await getKV(env, 'gpv'), t), ovr: cfg.ovr });
}
