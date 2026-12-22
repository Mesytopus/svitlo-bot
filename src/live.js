// The live card: one message at the bottom of the chat that keeps itself up to date.
import { keepFid, photoSrc } from './chart.js';
import { getCfg, getKV, setKV } from './db.js';
import { KB_LIVE_O, KB_LIVE_V } from './keyboards.js';
import { liveCaption, liveText } from './messages.js';
import { escH, setOwnerCommands, tg } from './telegram-api.js';
import { now } from './time.js';

export async function notify(env, text, info) {
  const { results } = await env.DB.prepare('SELECT id FROM chats').all();
  const live = (await getKV(env, 'live')) || {};
  const owner = await getKV(env, 'owner');
  let ch = false;
  for (const r of results) {
    if (live[r.id] && (await postLive(env, r.id, r.id === owner, live, text))) ch = true;
    else await tg(env, 'sendMessage', { chat_id: r.id, text });
  }
  if (ch) await setKV(env, 'live', live);
}

export async function postLive(env, chat, isOwner, live, text) {
  const t = now();
  const old = live[chat];
  const dev = (await getKV(env, 'dev')) || {},
    cfg = await getCfg(env),
    g = await getKV(env, 'gpv');
  const head = text ? escH(text) + '\n\n' : '',
    kb = isOwner ? KB_LIVE_O : KB_LIVE_V;
  let r = {};
  const ps = await photoSrc(env, g, t);
  if (ps) {
    r = await (
      await tg(env, 'sendPhoto', {
        chat_id: chat,
        photo: ps.src,
        caption: head + (await liveCaption(env, dev, cfg, g, t)),
        parse_mode: 'HTML',
        reply_markup: kb,
        disable_notification: !text,
      })
    )
      .json()
      .catch(() => ({}));
    if (r.ok) await keepFid(env, ps, r);
  }
  const ph = !!r.ok;
  if (!ph)
    r = await (
      await tg(env, 'sendMessage', {
        chat_id: chat,
        text: head + (await liveText(env, dev, cfg, g, t)),
        parse_mode: 'HTML',
        reply_markup: kb,
        disable_notification: !text,
      })
    )
      .json()
      .catch(() => ({}));
  if (!r.ok) return false;
  if (old) {
    const d = await (await tg(env, 'deleteMessage', { chat_id: chat, message_id: old.mid }))
      .json()
      .catch(() => ({}));
    if (!d.ok)
      await tg(
        env,
        old.ph ? 'editMessageCaption' : 'editMessageText',
        old.ph
          ? { chat_id: chat, message_id: old.mid, caption: '·' }
          : { chat_id: chat, message_id: old.mid, text: '·' },
      );
  }
  live[chat] = ph
    ? { mid: r.result.message_id, at: t, ph: 1, ik: ps.key }
    : { mid: r.result.message_id, at: t };
  return true;
}

export async function makeLive(env, chat, isOwner) {
  const live = (await getKV(env, 'live')) || {};
  if (await postLive(env, chat, isOwner, live, null)) await setKV(env, 'live', live);
}

export async function updateLive(env, g) {
  const t = now();
  if ((await getKV(env, 'livev')) !== 3) {
    await setKV(env, 'livev', 3);
    const owner = await getKV(env, 'owner');
    if (owner) await setOwnerCommands(env, owner);
    const { results } = await env.DB.prepare('SELECT id FROM chats').all();
    for (const r of results) {
      await tg(env, 'unpinAllChatMessages', { chat_id: r.id });
      await makeLive(env, r.id, r.id === owner);
    }
    return;
  }
  const live = await getKV(env, 'live');
  if (!live || !Object.keys(live).length) return;
  const owner = await getKV(env, 'owner');
  const mk = mkLive(env, (await getKV(env, 'dev')) || {}, await getCfg(env), g, t);
  let changed = false;
  for (const c of Object.keys(live)) {
    const L = live[c];
    if ((L.hold && L.hold > t) || (L.at && t - L.at < 50)) continue;
    if (L.hold) {
      delete L.hold;
      changed = true;
    }
    if (!L.at || t - L.at > 144000) {
      if (await postLive(env, +c, +c === owner, live, null)) changed = true;
      continue;
    }
    const j = await liveEdit(env, +c, L, +c === owner ? KB_LIVE_O : KB_LIVE_V, g, t, mk);
    if (L.ph) changed = true;
    if (
      !j.ok &&
      /not found|can't be edited/i.test(j.description || '') &&
      (await postLive(env, +c, +c === owner, live, null))
    )
      changed = true;
  }
  if (changed) await setKV(env, 'live', live);
}

export function mkLive(env, dev, cfg, g, t, extra) {
  const c = {};
  return async (chart) => {
    if (c[chart] === undefined)
      c[chart] =
        (chart ? await liveCaption(env, dev, cfg, g, t) : await liveText(env, dev, cfg, g, t)) +
        (extra || '');
    return c[chart];
  };
}

export async function liveEdit(env, chat, L, kb, g, t, mk) {
  if (!L.ph)
    return (
      await tg(env, 'editMessageText', {
        chat_id: chat,
        message_id: L.mid,
        text: await mk(false),
        parse_mode: 'HTML',
        reply_markup: kb,
      })
    )
      .json()
      .catch(() => ({}));
  const caption = await mk(true);
  const ps = await photoSrc(env, g, t);
  if (ps && ps.key !== L.ik) {
    const j = await (
      await tg(env, 'editMessageMedia', {
        chat_id: chat,
        message_id: L.mid,
        media: { type: 'photo', media: ps.src, caption, parse_mode: 'HTML' },
        reply_markup: kb,
      })
    )
      .json()
      .catch(() => ({}));
    if (j.ok) {
      L.ik = ps.key;
      await keepFid(env, ps, j);
      return j;
    }
    if (/not found/i.test(j.description || '')) return j;
  }
  return (
    await tg(env, 'editMessageCaption', {
      chat_id: chat,
      message_id: L.mid,
      caption,
      parse_mode: 'HTML',
      reply_markup: kb,
    })
  )
    .json()
    .catch(() => ({}));
}
