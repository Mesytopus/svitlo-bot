// Handles commands and button presses. Only the owner can control the boiler.
import { keepFid, photoSrc } from './chart.js';
import { DEFAULT_QUEUE } from './config.js';
import { getCfg, getKV, setKV } from './db.js';
import { refreshGpv } from './grid.js';
import {
  KB_BACK,
  KB_BMENU,
  KB_BOILER,
  KB_LIGHT,
  KB_LIVE_O,
  KB_LIVE_V,
  KB_SMENU,
  KB_VIEW,
} from './keyboards.js';
import { liveEdit, makeLive, mkLive } from './live.js';
import { boilerBlock, lightBlock, liveCaption, liveText, statsFor, upd } from './messages.js';
import { blocksText, parseSched, schedText } from './schedule.js';
import { randomCode, setOwnerCommands, tg } from './telegram-api.js';
import { dayKey, now, whenText } from './time.js';

export function applyCmd(cfg, t, d) {
  const [a, h] = d.split(':');
  if (a === 'on') {
    const hh = Math.min(Math.max(parseFloat(h) || 2, 0.25), 24);
    cfg.ovr = { on: true, until: t + Math.round(hh * 3600) };
    return `🔥 Увімкнеться протягом хвилини, до ${whenText(cfg.ovr.until)}. Потім — за розкладом.`;
  }
  if (a === 'off') {
    const hh = parseFloat(h);
    cfg.ovr = { on: false, until: hh > 0 ? t + Math.round(hh * 3600) : t + 3650 * 86400 };
    return hh > 0
      ? `⏸ Вимкнеться протягом хвилини, до ${whenText(cfg.ovr.until)}.`
      : '⏸ Вимкнеться протягом хвилини і буде вимкнений, доки не натиснете «За розкладом».';
  }
  cfg.ovr = null;
  return '🗓 Бойлер знову за розкладом.';
}

export async function onCallback(env, cq) {
  const ok = new Response('ok');
  const answer = (text) =>
    tg(env, 'answerCallbackQuery', text ? { callback_query_id: cq.id, text } : { callback_query_id: cq.id });
  if (!cq.message) {
    await answer();
    return ok;
  }
  const chat = cq.message.chat.id,
    mid = cq.message.message_id,
    d = cq.data || '';
  const known = await env.DB.prepare('SELECT id FROM chats WHERE id = ?').bind(chat).first();
  if (!known) {
    await answer();
    return ok;
  }
  const isOwner = chat === (await getKV(env, 'owner'));
  const live = (await getKV(env, 'live')) || {};
  const isLive = !!live[chat] && live[chat].mid === mid;
  const ph = !!cq.message.photo;
  const edit = (text, kb) =>
    tg(
      env,
      ph ? 'editMessageCaption' : 'editMessageText',
      ph
        ? { chat_id: chat, message_id: mid, caption: text, parse_mode: 'HTML', reply_markup: kb }
        : { chat_id: chat, message_id: mid, text, parse_mode: 'HTML', reply_markup: kb },
    );
  const t = now();
  if (d === 'bm' || d === 'sm') {
    if (d === 'bm' && !isOwner) {
      await answer('🔒 Керувати бойлером може лише власник');
      return ok;
    }
    const dev0 = (await getKV(env, 'dev')) || {};
    const g0 = await getKV(env, 'gpv');
    await edit(
      isLive
        ? await (ph ? liveCaption : liveText)(env, dev0, await getCfg(env), g0, t)
        : (await lightBlock(env, dev0, g0, t, ph)) + upd(t),
      d === 'bm' ? KB_BMENU : KB_SMENU,
    );
    if (isLive) {
      live[chat].hold = t + 300;
      await setKV(env, 'live', live);
    }
    await answer();
    return ok;
  }
  if (d.startsWith('st:')) {
    await edit(await statsFor(env, d.slice(3)), KB_BACK);
    if (isLive) {
      live[chat].hold = t + 300;
      await setKV(env, 'live', live);
    }
    await answer();
    return ok;
  }
  const cfg = await getCfg(env);
  const dev = (await getKV(env, 'dev')) || {};
  const g = await getKV(env, 'gpv');
  let note = '';
  if (['on', 'off', 'auto'].includes(d.split(':')[0])) {
    if (!isOwner) {
      await answer('🔒 Керувати бойлером може лише власник');
      return ok;
    }
    note = applyCmd(cfg, t, d);
    await setKV(env, 'cfg', cfg);
  }
  if (isLive) {
    if (live[chat].hold) {
      delete live[chat].hold;
      await setKV(env, 'live', live);
    }
    await liveEdit(
      env,
      chat,
      live[chat],
      isOwner ? KB_LIVE_O : KB_LIVE_V,
      g,
      t,
      mkLive(env, dev, cfg, g, t, note ? '\n\n' + note : ''),
    );
    await setKV(env, 'live', live);
  } else if (d === 'lt' || d === 'back')
    await edit((await lightBlock(env, dev, g, t, ph)) + upd(t), KB_LIGHT);
  else
    await edit(
      boilerBlock(dev, cfg, t, g) + upd(t) + (note ? '\n\n' + note : ''),
      isOwner ? KB_BOILER : KB_VIEW,
    );
  await answer(note ? note.slice(0, 190) : '');
  return ok;
}

export async function telegram(req, env) {
  const whsec = await getKV(env, 'whsec');
  if (!whsec || req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== whsec)
    return new Response('forbidden', { status: 403 });
  const upd2 = await req.json();
  if (upd2.callback_query) return await onCallback(env, upd2.callback_query);
  const msg = upd2.message;
  if (!msg || !msg.text) return new Response('ok');
  const chat = msg.chat.id;
  const [raw, ...args] = msg.text.trim().split(/\s+/);
  const cmd = raw.split('@')[0].toLowerCase();
  const reply = (text, kb) =>
    tg(env, 'sendMessage', kb ? { chat_id: chat, text, reply_markup: kb } : { chat_id: chat, text });
  const card = (text, kb) =>
    tg(
      env,
      'sendMessage',
      kb
        ? { chat_id: chat, text, parse_mode: 'HTML', reply_markup: kb }
        : { chat_id: chat, text, parse_mode: 'HTML' },
    );
  const known = await env.DB.prepare('SELECT id FROM chats WHERE id = ?').bind(chat).first();
  if (cmd === '/start' && !known) {
    const any = await env.DB.prepare('SELECT id FROM chats LIMIT 1').first();
    const invite = await getKV(env, 'invite');
    if (!any || (invite && args[0] === invite)) {
      await env.DB.prepare('INSERT OR IGNORE INTO chats (id) VALUES (?)').bind(chat).run();
      if (any) {
        await setKV(env, 'invite', null);
      } else {
        await setKV(env, 'owner', chat);
        await setOwnerCommands(env, chat);
      }
      await reply(
        '✅ Підписано на сповіщення про світло.\nЖива картка внизу чату оновлюється сама.\n/svitlo — світло, графік ДТЕК, статистика\n/boiler — бойлер',
      );
      await makeLive(env, chat, !any);
    } else {
      await reply('Попросіть код у власника бота і надішліть: /start КОД');
    }
    return new Response('ok');
  }
  if (!known) return new Response('ok');
  let owner = await getKV(env, 'owner');
  if (!owner) {
    owner = chat;
    await setKV(env, 'owner', owner);
    await setOwnerCommands(env, owner);
  }
  const isOwner = chat === owner;
  if (
    !isOwner &&
    (['/on', '/off', '/auto', '/invite'].includes(cmd) ||
      ((cmd === '/schedule' || cmd === '/queue') && args.length))
  ) {
    await reply('🔒 Змінювати налаштування може лише власник бота. Вам доступні /svitlo, /boiler і /live.');
    return new Response('ok');
  }
  const t = now();
  const cfg = await getCfg(env);
  const dev = (await getKV(env, 'dev')) || {};
  const g = await getKV(env, 'gpv');
  switch (cmd) {
    case '/svitlo':
    case '/light': {
      const ps = await photoSrc(env, g, t);
      const r = ps
        ? await (
            await tg(env, 'sendPhoto', {
              chat_id: chat,
              photo: ps.src,
              caption: (await lightBlock(env, dev, g, t, true)) + upd(t),
              parse_mode: 'HTML',
              reply_markup: KB_LIGHT,
            })
          )
            .json()
            .catch(() => ({}))
        : {};
      if (r.ok) await keepFid(env, ps, r);
      else await card((await lightBlock(env, dev, g, t)) + upd(t), KB_LIGHT);
      break;
    }
    case '/boiler':
      await card(boilerBlock(dev, cfg, t, g) + upd(t), isOwner ? KB_BOILER : KB_VIEW);
      break;
    case '/live':
      await makeLive(env, chat, isOwner);
      break;
    case '/start':
    case '/status':
      await card(await liveText(env, dev, cfg, g, t));
      break;
    case '/on':
    case '/off':
    case '/auto': {
      const note = applyCmd(cfg, t, cmd.slice(1) + ':' + (args[0] || ''));
      await setKV(env, 'cfg', cfg);
      await reply(note);
      break;
    }
    case '/schedule': {
      if (!args.length) {
        await reply(
          `🗓 Розклад бойлера: ${schedText(cfg.sched)}${isOwner ? '\nЗмінити: /schedule 23:00-07:00 16:00-18:00\nОчистити: /schedule off' : ''}`,
        );
        break;
      }
      const sched = args[0].toLowerCase() === 'off' ? [] : parseSched(args);
      if (!sched) {
        await reply('Не зрозумів. Приклад: /schedule 23:00-07:00 16:00-18:00');
        break;
      }
      cfg.sched = sched;
      await setKV(env, 'cfg', cfg);
      await reply(`✅ Новий розклад: ${schedText(sched)} (застосується протягом хвилини)`);
      break;
    }
    case '/queue': {
      if (!args[0] || !/^\d{1,2}\.\d$/.test(args[0])) {
        await reply(
          `Черга ДТЕК: ${(await getKV(env, 'queue')) || DEFAULT_QUEUE}${isOwner ? '\nЗмінити: /queue 1.1' : ''}`,
        );
        break;
      }
      await setKV(env, 'queue', args[0]);
      await setKV(env, 'gpv', { days: {}, fetchedAt: 0 });
      const g2 = await refreshGpv(env, true);
      const td = g2.days && g2.days[dayKey(t)];
      await reply(`✅ Черга ${args[0]}. Сьогодні: ${td ? blocksText(td) : 'немає даних'}`);
      break;
    }
    case '/invite': {
      const code = randomCode().slice(0, 8);
      await setKV(env, 'invite', code);
      await reply(`Перешліть цей рядок людині, яку хочете підключити (код одноразовий):\n/start ${code}`);
      break;
    }
    case '/today':
      await reply(await statsFor(env, 'd'));
      break;
    case '/week':
      await reply(await statsFor(env, 'w'));
      break;
    case '/month':
      await reply(await statsFor(env, 'm'));
      break;
    default:
      await reply(
        isOwner
          ? '/svitlo — світло, графік ДТЕК, статистика\n/boiler — бойлер і керування\n/live — жива картка вниз чату\n/schedule — розклад бойлера\n/queue — черга ДТЕК\n/invite — підключити ще когось'
          : '/svitlo — світло, графік ДТЕК, статистика\n/boiler — бойлер\n/live — жива картка вниз чату',
      );
  }
  return new Response('ok');
}
