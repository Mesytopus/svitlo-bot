// Presses of the inline buttons.
import { type BoilerMode, setBoilerMode } from '../boiler.ts';
import type { Env } from '../env.ts';
import { loadHome } from '../home.ts';
import { readState, writeState } from '../storage.ts';
import { type CallbackQuery, callTelegram, type InlineKeyboard } from './api.ts';
import { isKnownChat } from './chats.ts';
import {
  Action,
  backKeyboard,
  boilerKeyboard,
  boilerMenuKeyboard,
  powerKeyboard,
  statisticsMenuKeyboard,
} from './keyboards.ts';
import { pauseCard, updateCard } from './live-card.ts';
import {
  confirmBoilerMode,
  describeBoiler,
  describeHome,
  describePower,
  updatedAt,
} from './messages.ts';
import { loadStatistics } from './statistics.ts';

const boilerModes: Record<string, BoilerMode> = {
  [Action.boilerOn]: 'on',
  [Action.boilerOff]: 'off',
  [Action.boilerAuto]: 'auto',
};

/** Telegram cuts the pop-up text at 200 characters. */
const POPUP_LENGTH = 190;

export async function handleButton(env: Env, query: CallbackQuery): Promise<void> {
  const popup = await pressButton(env, query);
  await callTelegram(env, 'answerCallbackQuery', {
    callback_query_id: query.id,
    text: popup?.slice(0, POPUP_LENGTH),
  });
}

/** Does what the button says. Returns text for a pop-up, if there is something to say. */
async function pressButton(
  env: Env,
  { message, data = '' }: CallbackQuery,
): Promise<string | null> {
  if (!message || !(await isKnownChat(env, message.chat.id))) return null;

  const chatId = message.chat.id;
  const isOwner = chatId === (await readState(env, 'owner'));
  const [action, value = ''] = data.split(':');
  const mode = boilerModes[action];
  if ((mode || action === Action.boilerMenu) && !isOwner) {
    return '🔒 Керувати бойлером може лише власник';
  }

  const home = await loadHome(env);
  const withChart = Boolean(message.photo);
  const cards = (await readState(env, 'liveCards')) ?? {};
  const card = cards[chatId]?.messageId === message.message_id ? cards[chatId] : null;

  const edit = (text: string, keyboard: InlineKeyboard) =>
    callTelegram(env, withChart ? 'editMessageCaption' : 'editMessageText', {
      chat_id: chatId,
      message_id: message.message_id,
      [withChart ? 'caption' : 'text']: text,
      parse_mode: 'HTML',
      reply_markup: keyboard,
    });
  const powerText = () => describePower(home, { withChart }) + updatedAt(home.at);

  if (action === Action.boilerMenu || action === Action.statisticsMenu) {
    const text = card ? describeHome(home, { withChart }) : powerText();
    await edit(text, action === Action.boilerMenu ? boilerMenuKeyboard : statisticsMenuKeyboard);
  } else if (action === Action.statistics) {
    await edit(await loadStatistics(env, value, home), backKeyboard);
  } else {
    let note: string | null = null;
    if (mode) {
      home.boiler = setBoilerMode(home.boiler, mode, Number(value), home.at);
      await writeState(env, 'boiler', home.boiler);
      note = confirmBoilerMode(home.boiler);
    }
    if (card) {
      delete card.pausedUntil;
      await updateCard(env, home, chatId, card, note ?? undefined);
      await writeState(env, 'liveCards', cards);
    } else if (action === Action.power) {
      await edit(powerText(), powerKeyboard);
    } else {
      const text = describeBoiler(home, { withSchedule: true }) + updatedAt(home.at);
      await edit(note ? `${text}\n\n${note}` : text, boilerKeyboard(isOwner));
    }
    return note;
  }

  if (card) {
    pauseCard(card, home.at);
    await writeState(env, 'liveCards', cards);
  }
  return null;
}
