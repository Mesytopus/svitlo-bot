// One-time setup page: paste the bot token, the webhook connects itself.
import { DEFAULT_CFG } from './config.js';
import { getKV, setKV } from './db.js';
import { VIEW_CMDS } from './keyboards.js';
import { randomCode, tg } from './telegram-api.js';

export const page = (body) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Світло-бот</title><body style="font-family:system-ui;max-width:520px;margin:40px auto;padding:0 16px;line-height:1.5">${body}</body>`,
    { headers: { 'content-type': 'text/html; charset=utf-8' } },
  );

export async function setup(req, env, url) {
  if (await getKV(env, 'token'))
    return page('<h2>✅ Бот уже налаштований</h2><p>Відкрийте бота в Telegram і надішліть /start.</p>');
  if (req.method !== 'POST') {
    return page(
      '<h2>Світло-бот: налаштування</h2><p>Вставте токен, який видав @BotFather:</p><form method="post"><input name="token" style="width:100%;padding:10px;font-size:16px" placeholder="123456789:AA..." autocomplete="off" required><p><button style="padding:10px 20px;font-size:16px">Зберегти</button></p></form>',
    );
  }
  const form = await req.formData();
  const token = String(form.get('token') || '').trim();
  const me = await (await tg(env, 'getMe', {}, token)).json().catch(() => ({}));
  if (!me.ok)
    return page(
      '<h2>❌ Токен не підійшов</h2><p>Перевірте його в @BotFather і <a href="/setup">спробуйте ще раз</a>.</p>',
    );
  const whsec = randomCode();
  await setKV(env, 'whsec', whsec);
  const hook = await (
    await tg(
      env,
      'setWebhook',
      { url: `${url.origin}/tg`, secret_token: whsec, allowed_updates: ['message', 'callback_query'] },
      token,
    )
  ).json();
  if (!hook.ok) return page('<h2>❌ Не вдалося підключити бота</h2><p>' + (hook.description || '') + '</p>');
  await tg(env, 'setMyCommands', { commands: VIEW_CMDS }, token);
  await setKV(env, 'hookv', 3);
  if (!(await getKV(env, 'cfg'))) await setKV(env, 'cfg', DEFAULT_CFG);
  await setKV(env, 'token', token);
  const name = me.result && me.result.username;
  return page(
    `<h2>✅ Готово</h2><p>Відкрийте <a href="https://t.me/${name}">@${name}</a> у Telegram і натисніть <b>Start</b>.</p>`,
  );
}
