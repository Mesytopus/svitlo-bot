// The live card: one message at the bottom of the chat that the bot keeps up to date.
import { findChart, rememberChart } from '../chart/image.ts';
import type { Env } from '../env.ts';
import { type Home, loadHome } from '../home.ts';
import { type LiveCard, readState, writeState } from '../storage.ts';
import { HOUR, MINUTE } from '../time.ts';
import { callTelegram, escapeHtml, type Message, type Reply } from './api.ts';
import { listChats } from './chats.ts';
import { liveCardKeyboard } from './keyboards.ts';
import { describeHome } from './messages.ts';

/** Telegram lets a bot delete its message for 48 hours, so the card is replaced before that. */
const CARD_MAX_AGE = 40 * HOUR;

const MENU_PAUSE = 5 * MINUTE;

/** Tells everyone. The news goes on top of a fresh live card, so the chat stays short. */
export async function notifyAll(env: Env, notice: string): Promise<void> {
  const home = await loadHome(env);
  const cards = (await readState(env, 'liveCards')) ?? {};
  for (const chatId of await listChats(env)) {
    if (!cards[chatId] || !(await replaceCard(env, home, cards, chatId, notice))) {
      await callTelegram(env, 'sendMessage', { chat_id: chatId, text: notice });
    }
  }
  await writeState(env, 'liveCards', cards);
}

export async function postLiveCard(env: Env, chatId: number): Promise<void> {
  const cards = (await readState(env, 'liveCards')) ?? {};
  if (await replaceCard(env, await loadHome(env), cards, chatId)) {
    await writeState(env, 'liveCards', cards);
  }
}

/** Runs every minute. */
export async function refreshLiveCards(env: Env): Promise<void> {
  const cards = await readState(env, 'liveCards');
  if (!cards) return;
  const home = await loadHome(env);
  for (const [id, card] of Object.entries(cards)) {
    const chatId = Number(id);
    if (card.pausedUntil && card.pausedUntil > home.at) continue;
    delete card.pausedUntil;
    const age = home.at - card.postedAt;
    if (age < MINUTE - 10) continue; // Just posted
    if (age > CARD_MAX_AGE) {
      await replaceCard(env, home, cards, chatId);
      continue;
    }
    const reply = await updateCard(env, home, chatId, card);
    if (isMessageGone(reply)) await replaceCard(env, home, cards, chatId);
  }
  await writeState(env, 'liveCards', cards);
}

/** Someone opened a menu on the card: leave it alone until they are done. */
export function pauseCard(card: LiveCard, at: number): void {
  card.pausedUntil = at + MENU_PAUSE;
}

/** Posts a new card and removes the old one. Changes `cards`; returns false if posting failed. */
async function replaceCard(
  env: Env,
  home: Home,
  cards: Record<string, LiveCard>,
  chatId: number,
  notice?: string,
): Promise<boolean> {
  const sent = await sendHome(env, home, chatId, {
    keyboard: liveCardKeyboard(chatId === (await readState(env, 'owner'))),
    text: (withChart) =>
      `${notice ? `${escapeHtml(notice)}\n\n` : ''}${describeHome(home, { withChart })}`,
    silent: !notice,
  });
  if (!sent) return false;

  const old = cards[chatId];
  if (old) await removeMessage(env, chatId, old);
  cards[chatId] = { ...sent, postedAt: home.at };
  return true;
}

/** Sends the chart with a caption, or plain text if the picture fails. */
export async function sendHome(
  env: Env,
  home: Home,
  chatId: number,
  message: { text: (withChart: boolean) => string; keyboard: object; silent?: boolean },
): Promise<Pick<LiveCard, 'messageId' | 'chartVersion'> | null> {
  const common = {
    chat_id: chatId,
    parse_mode: 'HTML',
    reply_markup: message.keyboard,
    disable_notification: message.silent ?? false,
  };
  const chart = await findChart(env, home);
  if (chart) {
    const { result } = await callTelegram<Message>(env, 'sendPhoto', {
      ...common,
      photo: chart.source,
      caption: message.text(true),
    });
    if (result) {
      await rememberChart(env, chart, result);
      return { messageId: result.message_id, chartVersion: chart.version };
    }
  }
  const { result } = await callTelegram<Message>(env, 'sendMessage', {
    ...common,
    text: message.text(false),
  });
  return result ? { messageId: result.message_id } : null;
}

/** Edits the card in place. Changes `card` when it gets a new chart. */
export async function updateCard(
  env: Env,
  home: Home,
  chatId: number,
  card: LiveCard,
  note?: string,
): Promise<Reply<Message>> {
  const withChart = card.chartVersion !== undefined;
  const text = `${describeHome(home, { withChart })}${note ? `\n\n${note}` : ''}`;
  const common = {
    chat_id: chatId,
    message_id: card.messageId,
    reply_markup: liveCardKeyboard(chatId === (await readState(env, 'owner'))),
  };
  if (!withChart) {
    return callTelegram(env, 'editMessageText', { ...common, text, parse_mode: 'HTML' });
  }

  const chart = await findChart(env, home);
  if (chart && chart.version !== card.chartVersion) {
    const reply = await callTelegram<Message>(env, 'editMessageMedia', {
      ...common,
      media: { type: 'photo', media: chart.source, caption: text, parse_mode: 'HTML' },
    });
    if (reply.result) {
      card.chartVersion = chart.version;
      await rememberChart(env, chart, reply.result);
      return reply;
    }
    if (isMessageGone(reply)) return reply;
  }
  return callTelegram(env, 'editMessageCaption', { ...common, caption: text, parse_mode: 'HTML' });
}

async function removeMessage(env: Env, chatId: number, card: LiveCard): Promise<void> {
  const message = { chat_id: chatId, message_id: card.messageId };
  const { ok } = await callTelegram(env, 'deleteMessage', message);
  if (ok) return;
  // Too old to delete: shrink it to a dot instead.
  if (card.chartVersion === undefined) {
    await callTelegram(env, 'editMessageText', { ...message, text: '·' });
  } else {
    await callTelegram(env, 'editMessageCaption', { ...message, caption: '·' });
  }
}

const isMessageGone = ({ ok, description = '' }: Reply<unknown>) =>
  !ok && /not found|can't be edited/i.test(description);
