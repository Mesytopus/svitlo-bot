// Command menus and inline keyboards.
import type { InlineButton, InlineKeyboard } from './api.ts';

export const GUEST_COMMANDS = [
  { command: 'svitlo', description: 'Світло, графік ДТЕК, статистика' },
  { command: 'boiler', description: 'Бойлер' },
  { command: 'live', description: 'Жива картка вниз чату' },
];

export const OWNER_COMMANDS = [
  ...GUEST_COMMANDS,
  { command: 'schedule', description: 'Розклад бойлера' },
  { command: 'queue', description: 'Черга ДТЕК' },
  { command: 'invite', description: 'Підключити ще когось (лише перегляд)' },
];

/** What each button sends back: an action, sometimes with a value after the colon. */
export const Action = {
  boilerMenu: 'boiler-menu',
  boilerOn: 'boiler-on',
  boilerOff: 'boiler-off',
  boilerAuto: 'boiler-auto',
  boiler: 'boiler',
  statisticsMenu: 'statistics-menu',
  statistics: 'statistics',
  power: 'power',
} as const;

const button = (text: string, callback_data: string): InlineButton => ({ text, callback_data });

const keyboard = (...rows: InlineButton[][]): InlineKeyboard => ({ inline_keyboard: rows });

const statisticsRow = [
  button('📊 Сьогодні', `${Action.statistics}:today`),
  button('7 днів', `${Action.statistics}:week`),
  button('30 днів', `${Action.statistics}:month`),
];

const boilerRows = [
  [
    button('🔥 1 год', `${Action.boilerOn}:1`),
    button('🔥 2 год', `${Action.boilerOn}:2`),
    button('🔥 3 год', `${Action.boilerOn}:3`),
  ],
  [button('⏸ Вимкнути', Action.boilerOff), button('🗓 За розкладом', Action.boilerAuto)],
];

const backRow = [button('◀ Назад', Action.power)];
const refreshPowerRow = [button('🔄 Оновити', Action.power)];
const refreshBoilerRow = [button('🔄 Оновити', Action.boiler)];
const statisticsButton = button('📊 Статистика', Action.statisticsMenu);

export const powerKeyboard = keyboard(statisticsRow, refreshPowerRow);
export const boilerMenuKeyboard = keyboard(...boilerRows, backRow);
export const statisticsMenuKeyboard = keyboard(statisticsRow, backRow);
export const backKeyboard = keyboard(backRow);

export const boilerKeyboard = (isOwner: boolean) =>
  isOwner ? keyboard(...boilerRows, refreshBoilerRow) : keyboard(refreshBoilerRow);

export const liveCardKeyboard = (isOwner: boolean) =>
  isOwner
    ? keyboard([button('♨️ Бойлер', Action.boilerMenu), statisticsButton], refreshPowerRow)
    : keyboard([statisticsButton], refreshPowerRow);
