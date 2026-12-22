// Commands typed in the chat. Guests can look, only the owner can change things.
import { type BoilerMode, formatSchedule, parseSchedule, setBoilerMode } from '../boiler.ts';
import { DEFAULT_GROUP } from '../config.ts';
import type { Env } from '../env.ts';
import { loadHome } from '../home.ts';
import { describeDay } from '../power/plan.ts';
import { refreshPlan } from '../power/watchdog.ts';
import { randomCode, readBoiler, readState, writeState } from '../storage.ts';
import { dayKey, now } from '../time.ts';
import { callTelegram, type InlineKeyboard } from './api.ts';
import { addChat, isKnownChat } from './chats.ts';
import { boilerKeyboard, OWNER_COMMANDS, powerKeyboard } from './keyboards.ts';
import { postLiveCard, sendHome } from './live-card.ts';
import {
  confirmBoilerMode,
  describeBoiler,
  describeHome,
  describePower,
  updatedAt,
} from './messages.ts';
import { loadStatistics } from './statistics.ts';

const GUEST_HELP = `/svitlo — світло, графік ДТЕК, статистика
/boiler — бойлер
/live — жива картка вниз чату`;

const OWNER_HELP = `/svitlo — світло, графік ДТЕК, статистика
/boiler — бойлер і керування
/live — жива картка вниз чату
/schedule — розклад бойлера
/queue — черга ДТЕК
/invite — підключити ще когось`;

const SCHEDULE_EXAMPLE = '/schedule 23:00-07:00 16:00-18:00';

export async function handleCommand(env: Env, chatId: number, text: string): Promise<void> {
  const [first, ...args] = text.trim().split(/\s+/);
  const command = first.split('@')[0].toLowerCase();

  if (!(await isKnownChat(env, chatId))) {
    if (command === '/start') await join(env, chatId, args[0]);
    return;
  }

  const isOwner = chatId === (await readState(env, 'owner'));
  if (!isOwner && changesSettings(command, args)) {
    await reply(
      env,
      chatId,
      '🔒 Змінювати налаштування може лише власник бота. Вам доступні /svitlo, /boiler і /live.',
    );
    return;
  }

  switch (command) {
    case '/svitlo':
      return sendPower(env, chatId);
    case '/boiler':
      return sendBoiler(env, chatId, isOwner);
    case '/live':
      return postLiveCard(env, chatId);
    case '/start':
      return reply(env, chatId, describeHome(await loadHome(env), { withChart: false }));
    case '/on':
    case '/off':
    case '/auto':
      return switchBoiler(env, chatId, command.slice(1) as BoilerMode, Number(args[0]));
    case '/schedule':
      return editSchedule(env, chatId, isOwner, args);
    case '/queue':
      return editGroup(env, chatId, isOwner, args[0]);
    case '/invite':
      return sendInvite(env, chatId);
    case '/today':
    case '/week':
    case '/month':
      return reply(env, chatId, await loadStatistics(env, command.slice(1), await loadHome(env)));
    default:
      return reply(env, chatId, isOwner ? OWNER_HELP : GUEST_HELP);
  }
}

function changesSettings(command: string, args: string[]): boolean {
  if (['/on', '/off', '/auto', '/invite'].includes(command)) return true;
  return ['/schedule', '/queue'].includes(command) && args.length > 0;
}

async function reply(
  env: Env,
  chatId: number,
  text: string,
  keyboard?: InlineKeyboard,
): Promise<void> {
  await callTelegram(env, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: keyboard,
  });
}

/** Lets a chat in by its one-time code. The first one becomes the owner. */
async function join(env: Env, chatId: number, code?: string): Promise<void> {
  const invite = await readState(env, 'invite');
  if (!invite || code !== invite) {
    return reply(env, chatId, 'Попросіть код у власника бота і надішліть: /start КОД');
  }
  await writeState(env, 'invite', null);
  await addChat(env, chatId);

  const isFirst = (await readState(env, 'owner')) === null;
  if (isFirst) {
    await writeState(env, 'owner', chatId);
    await callTelegram(env, 'setMyCommands', {
      commands: OWNER_COMMANDS,
      scope: { type: 'chat', chat_id: chatId },
    });
  }
  await reply(
    env,
    chatId,
    '✅ Підписано на сповіщення про світло.\nЖива картка внизу чату оновлюється сама.\n/svitlo — світло, графік ДТЕК, статистика\n/boiler — бойлер',
  );
  await postLiveCard(env, chatId);
}

async function sendPower(env: Env, chatId: number): Promise<void> {
  const home = await loadHome(env);
  await sendHome(env, home, chatId, {
    text: (withChart) => describePower(home, { withChart }) + updatedAt(home.at),
    keyboard: powerKeyboard,
  });
}

async function sendBoiler(env: Env, chatId: number, isOwner: boolean): Promise<void> {
  const home = await loadHome(env);
  const text = describeBoiler(home, { withSchedule: true }) + updatedAt(home.at);
  await reply(env, chatId, text, boilerKeyboard(isOwner));
}

async function switchBoiler(
  env: Env,
  chatId: number,
  mode: BoilerMode,
  hours: number,
): Promise<void> {
  const boiler = setBoilerMode(await readBoiler(env), mode, hours, now());
  await writeState(env, 'boiler', boiler);
  await reply(env, chatId, confirmBoilerMode(boiler));
}

async function editSchedule(
  env: Env,
  chatId: number,
  isOwner: boolean,
  args: string[],
): Promise<void> {
  const boiler = await readBoiler(env);
  if (!args.length) {
    const hint = isOwner ? `\nЗмінити: ${SCHEDULE_EXAMPLE}\nОчистити: /schedule off` : '';
    return reply(env, chatId, `🗓 Розклад бойлера: ${formatSchedule(boiler.schedule)}${hint}`);
  }
  const schedule = args[0].toLowerCase() === 'off' ? [] : parseSchedule(args);
  if (!schedule) return reply(env, chatId, `Не зрозумів. Приклад: ${SCHEDULE_EXAMPLE}`);
  await writeState(env, 'boiler', { ...boiler, schedule });
  await reply(
    env,
    chatId,
    `✅ Новий розклад: ${formatSchedule(schedule)} (застосується протягом хвилини)`,
  );
}

async function editGroup(
  env: Env,
  chatId: number,
  isOwner: boolean,
  group?: string,
): Promise<void> {
  if (!group || !/^\d{1,2}\.\d$/.test(group)) {
    const current = (await readState(env, 'group')) ?? DEFAULT_GROUP;
    return reply(env, chatId, `Черга ДТЕК: ${current}${isOwner ? '\nЗмінити: /queue 1.1' : ''}`);
  }
  await writeState(env, 'group', group);
  const plan = await refreshPlan(env);
  const today = plan.days[dayKey(now())];
  await reply(
    env,
    chatId,
    `✅ Черга ${group}. Сьогодні: ${today ? describeDay(today) : 'немає даних'}`,
  );
}

async function sendInvite(env: Env, chatId: number): Promise<void> {
  const code = randomCode().slice(0, 8);
  await writeState(env, 'invite', code);
  await reply(
    env,
    chatId,
    `Перешліть цей рядок людині, яку хочете підключити (код одноразовий):\n/start ${code}`,
  );
}
