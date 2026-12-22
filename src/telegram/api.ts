// The part of the Telegram Bot API this bot uses. https://core.telegram.org/bots/api
import type { Env } from '../env.ts';

export interface InlineButton {
  text: string;
  callback_data: string;
}

export interface InlineKeyboard {
  inline_keyboard: InlineButton[][];
}

export interface Message {
  message_id: number;
  chat: { id: number };
  text?: string;
  photo?: { file_id: string }[];
}

export interface CallbackQuery {
  id: string;
  data?: string;
  message?: Message;
}

export interface Update {
  message?: Message;
  callback_query?: CallbackQuery;
}

export interface Reply<Result> {
  ok: boolean;
  result?: Result;
  description?: string;
}

/** Calls a Bot API method. Never throws: a failed call returns `ok: false`. */
export async function callTelegram<Result = unknown>(
  env: Env,
  method: string,
  payload: object = {},
): Promise<Reply<Result>> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await response.json();
  } catch {
    // The error itself may contain the bot token, so it is not logged.
    console.error(`Telegram did not answer ${method}`);
    return { ok: false };
  }
}

export const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
