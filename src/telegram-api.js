// Telegram Bot API call and small helpers.
import { getKV } from './db.js';
import { OWNER_CMDS, VIEW_CMDS } from './keyboards.js';

export const randomCode = () => crypto.randomUUID().replace(/-/g, '');

export async function tg(env, method, payload, token) {
  token = token || (await getKV(env, 'token'));
  if (!token) return new Response('{"ok":false}');
  return fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function setOwnerCommands(env, owner) {
  await tg(env, 'setMyCommands', { commands: VIEW_CMDS });
  await tg(env, 'setMyCommands', { commands: OWNER_CMDS, scope: { type: 'chat', chat_id: owner } });
}

export const escH = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
