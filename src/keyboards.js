// Bot commands and inline keyboards.

export const VIEW_CMDS = [
  { command: 'svitlo', description: 'Світло, графік ДТЕК, статистика' },
  { command: 'boiler', description: 'Бойлер' },
  { command: 'live', description: 'Жива картка вниз чату' },
];

export const OWNER_CMDS = VIEW_CMDS.concat([
  { command: 'schedule', description: 'Розклад бойлера' },
  { command: 'queue', description: 'Черга ДТЕК' },
  { command: 'invite', description: 'Підключити ще когось (лише перегляд)' },
]);

export const ROW_STATS = [
  { text: '📊 Сьогодні', callback_data: 'st:d' },
  { text: '7 днів', callback_data: 'st:w' },
  { text: '30 днів', callback_data: 'st:m' },
];

export const ROW_BOIL = [
  [
    { text: '🔥 1 год', callback_data: 'on:1' },
    { text: '🔥 2 год', callback_data: 'on:2' },
    { text: '🔥 3 год', callback_data: 'on:3' },
  ],
  [
    { text: '⏸ Вимкнути', callback_data: 'off' },
    { text: '🗓 За розкладом', callback_data: 'auto' },
  ],
];

export const KB_LIGHT = { inline_keyboard: [ROW_STATS, [{ text: '🔄 Оновити', callback_data: 'lt' }]] };

export const KB_BOILER = {
  inline_keyboard: ROW_BOIL.concat([[{ text: '🔄 Оновити', callback_data: 'bl' }]]),
};

export const KB_VIEW = { inline_keyboard: [[{ text: '🔄 Оновити', callback_data: 'bl' }]] };

export const KB_LIVE_O = {
  inline_keyboard: [
    [
      { text: '♨️ Бойлер', callback_data: 'bm' },
      { text: '📊 Статистика', callback_data: 'sm' },
    ],
    [{ text: '🔄 Оновити', callback_data: 'lt' }],
  ],
};

export const KB_LIVE_V = {
  inline_keyboard: [
    [{ text: '📊 Статистика', callback_data: 'sm' }],
    [{ text: '🔄 Оновити', callback_data: 'lt' }],
  ],
};

export const KB_BMENU = { inline_keyboard: ROW_BOIL.concat([[{ text: '◀ Назад', callback_data: 'back' }]]) };

export const KB_SMENU = { inline_keyboard: [ROW_STATS, [{ text: '◀ Назад', callback_data: 'back' }]] };

export const KB_BACK = { inline_keyboard: [[{ text: '◀ Назад', callback_data: 'back' }]] };
