// One-time setup page: connects the bot to this worker and gives the owner a personal link.
import type { Env } from './env.ts';
import { isSameSecret } from './security.ts';
import { ensureSecret, randomCode, readState, writeState } from './storage.ts';
import { callTelegram, escapeHtml } from './telegram/api.ts';
import { GUEST_COMMANDS } from './telegram/keyboards.ts';

export function showSetup(): Response {
  return page(`<h1>Налаштування бота</h1>
    <p>Вставте токен бота від @BotFather, щоб підтвердити, що це ваш бот.</p>
    <form method="post">
      <label for="token">Токен</label>
      <input id="token" name="token" type="password" autocomplete="off" required>
      <button>Підключити</button>
    </form>`);
}

export async function runSetup(request: Request, env: Env): Promise<Response> {
  const token = (await request.formData()).get('token');
  if (!(await isSameSecret(token, env.BOT_TOKEN))) {
    return page(
      '<h1>Токен не підійшов</h1><p>Він має збігатися з BOT_TOKEN. <a href="/setup">Спробувати ще раз</a></p>',
      403,
    );
  }

  const { origin } = new URL(request.url);
  const webhook = await callTelegram(env, 'setWebhook', {
    url: `${origin}/telegram`,
    secret_token: await ensureSecret(env, 'webhookSecret'),
    allowed_updates: ['message', 'callback_query'],
  });
  const bot = await callTelegram<{ username: string }>(env, 'getMe');
  if (!webhook.ok || !bot.result) {
    const reason = escapeHtml(webhook.description ?? bot.description ?? '');
    return page(`<h1>Не вдалося підключити бота</h1><p>${reason}</p>`, 502);
  }
  await writeState(env, 'origin', origin);
  await callTelegram(env, 'setMyCommands', { commands: GUEST_COMMANDS });

  if ((await readState(env, 'owner')) !== null) {
    return page('<h1>Готово</h1><p>Підключення оновлено. Власник бота не змінився.</p>');
  }
  const invite = randomCode().slice(0, 8);
  await writeState(env, 'invite', invite);
  const link = `https://t.me/${bot.result.username}?start=${invite}`;
  return page(
    `<h1>Готово</h1><p>Відкрийте <a href="${escapeHtml(link)}">своє посилання на бота</a> і натисніть Start. Хто відкриє його першим, стане власником.</p>`,
  );
}

function page(content: string, status = 200): Response {
  const html = `<!doctype html>
<html lang="uk">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Світло: налаштування</title>
    <style>
      :root { color-scheme: light dark; font: 1rem/1.5 system-ui, sans-serif; }
      body { max-width: 30rem; margin: 3rem auto; padding: 0 1rem; }
      input, button { display: block; box-sizing: border-box; width: 100%; margin-top: 0.5rem; padding: 0.75rem; font: inherit; }
    </style>
  </head>
  <body>${content}</body>
</html>`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}
