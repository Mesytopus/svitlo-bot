// Messages and button presses from Telegram.
import type { Env } from '../env.ts';
import { isSameSecret } from '../security.ts';
import { readState } from '../storage.ts';
import type { Update } from './api.ts';
import { handleButton } from './buttons.ts';
import { handleCommand } from './commands.ts';

export async function handleTelegram(request: Request, env: Env): Promise<Response> {
  const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
  if (!(await isSameSecret(secret, await readState(env, 'webhookSecret')))) {
    return new Response('Forbidden', { status: 403 });
  }
  const update = await request.json<Update>();
  if (update.callback_query) await handleButton(env, update.callback_query);
  else if (update.message?.text)
    await handleCommand(env, update.message.chat.id, update.message.text);
  return new Response('OK');
}
