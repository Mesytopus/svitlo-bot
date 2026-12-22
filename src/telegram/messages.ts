// The words the bot uses. Pure functions from the state of the home to message text (HTML).
import {
  activeOverride,
  type BoilerSettings,
  describeNextChange,
  effectiveSchedule,
  extraHeating,
  formatSchedule,
  formatSteps,
  UNTIL_CHANGED,
} from '../boiler.ts';
import type { Home } from '../home.ts';
import type { Statistics } from '../power/outages.ts';
import {
  describeDay,
  isPlannedOff,
  isPowerOn,
  nextPlannedCut,
  type Period,
  plannedCutEnd,
} from '../power/plan.ts';
import {
  DAY,
  dayKey,
  formatDuration,
  formatMoment,
  formatTime,
  HALF_HOUR,
  HOUR,
  MINUTE,
  secondsIntoDay,
  startOfDay,
} from '../time.ts';

interface Options {
  /** The message goes under the chart picture, so it doesn't repeat the schedule in text. */
  withChart: boolean;
}

/** The whole card: power, boiler, time of the update. */
export function describeHome(home: Home, options: Options): string {
  return `${describePower(home, options)}\n\n${describeBoiler(home)}${updatedAt(home.at)}`;
}

export const updatedAt = (at: number) => `\n<i>Оновлено о ${formatTime(at)}</i>`;

export function describePower(home: Home, options: Options): string {
  return [
    ...powerNow(home),
    ...planAhead(home, options),
    `Сьогодні без світла: ${powerCutsToday(home.outagesToday)}`,
  ].join('\n');
}

function powerNow({ at, relay, plan }: Home): string[] {
  if (!relay) return ["❔ Реле ще не виходило на зв'язок"];
  const plannedOff = isPlannedOff(plan, at);
  const cutEnd = plannedCutEnd(plan, at);

  if (!relay.online) {
    const lines = [
      `🔴 <b>Світла немає ${formatDuration(at - relay.lastSeen)}</b> (з ~${formatMoment(relay.lastSeen)})`,
    ];
    if (plannedOff === true) {
      lines.push(
        `За графіком світло з ${formatTime(cutEnd)} (через ${formatDuration(cutEnd - at)})`,
      );
    }
    if (plannedOff === false) lines.push('⚠️ Позапланово: за графіком світло мало бути');
    return lines;
  }

  const lines = [
    `🟢 <b>Світло є ${formatDuration(at - relay.powerSince)}</b> (з ${formatMoment(relay.powerSince)})`,
  ];
  if (plannedOff === true) {
    lines.push(`⚠️ За графіком зараз відключення до ${formatTime(cutEnd)}, але світло є`);
  }
  return lines;
}

function planAhead({ at, plan, outagesToday }: Home, { withChart }: Options): string[] {
  const today = plan?.days[dayKey(at)];
  if (!plan || !today) return ['📅 Графік ДТЕК на сьогодні ще не завантажено'];

  const lines: string[] = [];
  if (!withChart) {
    lines.push('', `📅 Черга ${plan.group}, сьогодні:`);
    lines.push(`<pre>${drawTextChart(today, outagesToday, at)}</pre>`);
  }

  const next = nextPlannedCut(plan, at);
  if (next) {
    const tomorrow = dayKey(next.start) === dayKey(at) ? '' : ' (завтра)';
    const times = `${formatTime(next.start)}–${formatTime(next.end)}`;
    lines.push(
      `Наступне відключення: ${times}${tomorrow}, через ${formatDuration(next.start - at)}`,
    );
  } else {
    lines.push('Відключень за графіком попереду не видно');
  }

  const tomorrow = plan.days[dayKey(at + DAY)];
  if (tomorrow && !withChart) lines.push(`Завтра: ${describeDay(tomorrow)}`);
  if (plan.checkedAt && Date.parse(plan.checkedAt) / 1000 < at - 2 * HOUR) {
    lines.push('⚠️ Дані графіка ДТЕК давно не оновлювались');
  }
  return lines;
}

function powerCutsToday(outages: Period[]): string {
  if (!outages.length) return 'жодного разу';
  const total = outages.reduce((sum, { start, end }) => sum + end - start, 0);
  return `${formatDuration(total)}, відключень: ${outages.length}`;
}

export function describeBoiler(home: Home, { withSchedule = false } = {}): string {
  const { at, boiler, relay, plan } = home;
  const lines = [`♨️ <b>Бойлер: ${boilerPower(home)}</b>`, describeBoilerMode(home)];
  const extra = extraHeating(boiler, plan, at);
  if (extra.length) lines.push(`⚡ Через графік ДТЕК додатково: ${formatSteps(extra)}`);
  if (withSchedule) lines.push(`Розклад: ${formatSchedule(boiler.schedule)}`);

  const details: string[] = [];
  if (relay?.online && relay.temperature !== null) {
    details.push(`реле ${relay.temperature.toFixed(1)} °C`);
  }
  if (relay?.online && relay.rssi !== null) details.push(`Wi-Fi ${relay.rssi} dBm`);
  if (details.length) lines.push(`<i>${details.join(' · ')}</i>`);
  return lines.join('\n');
}

function boilerPower({ relay }: Home): string {
  if (relay && !relay.online) return 'без світла';
  return relay?.output ? 'живлення увімкнене' : 'живлення вимкнене';
}

function describeBoilerMode({ at, boiler, plan }: Home): string {
  const override = activeOverride(boiler, at);
  if (!override) return describeNextChange(effectiveSchedule(boiler, plan, at), at);
  if (override.catchUp) return `Догрів після відключення до ${formatMoment(override.until)}`;
  if (override.on) return `Увімкнено вручну до ${formatMoment(override.until)}`;
  if (override.until === UNTIL_CHANGED) {
    return 'Вимкнено вручну, доки не натиснете «За розкладом»';
  }
  return `Вимкнено вручну до ${formatMoment(override.until)}`;
}

/** Confirms what was just set with a button or a command. */
export function confirmBoilerMode({ override }: BoilerSettings): string {
  if (!override) return '🗓 Бойлер знову за розкладом.';
  const until = formatMoment(override.until);
  if (override.on) return `🔥 Увімкнеться протягом хвилини, до ${until}. Потім — за розкладом.`;
  if (override.until === UNTIL_CHANGED) {
    return '⏸ Вимкнеться протягом хвилини і буде вимкнений, доки не натиснете «За розкладом».';
  }
  return `⏸ Вимкнеться протягом хвилини, до ${until}.`;
}

export function describeStatistics(title: string, statistics: Statistics): string {
  const { count, shortCount, total, longest, planned, unplanned, boilerOn } = statistics;
  const lines = [
    `📊 ${title}`,
    `Відключень: ${count}${shortCount ? ` (коротких, до 3 хв: ${shortCount})` : ''}`,
    `Без світла: ${formatDuration(total)}`,
    `Найдовше: ${formatDuration(longest)}`,
  ];
  if (planned + unplanned > 0) {
    lines.push(
      `  за графіком: ${formatDuration(planned)}, позапланово: ${formatDuration(unplanned)}`,
    );
  }
  lines.push(`Бойлер (реле увімкнене): ${formatDuration(boilerOn)}`);
  return lines.join('\n');
}

/** Plan and fact for the day in monospace, for when the picture can't be sent. */
function drawTextChart(day: string, outages: Period[], at: number): string {
  const midnight = startOfDay(at);
  const hadPower = (from: number, to: number) => {
    const off = outages.reduce(
      (sum, { start, end }) => sum + Math.max(0, Math.min(end, to) - Math.max(start, from)),
      0,
    );
    const isShortSpan = to - from < 5 * MINUTE;
    return isShortSpan ? off === 0 : off < 5 * MINUTE;
  };

  let plan = '';
  let fact = '';
  for (let hour = 0; hour < 24; hour++) {
    plan += halfHoursCell(isPowerOn(day, hour * 2), isPowerOn(day, hour * 2 + 1));
    const start = midnight + hour * HOUR;
    const middle = start + HALF_HOUR;
    if (start >= at) continue;
    const firstHalf = hadPower(start, Math.min(middle, at));
    if (middle < at) fact += halfHoursCell(firstHalf, hadPower(middle, Math.min(start + HOUR, at)));
    else fact += firstHalf ? '█' : '░';
  }

  const column = 7 + Math.floor(secondsIntoDay(at) / HOUR);
  const time = formatTime(at);
  const pointer =
    column > 25 ? `${' '.repeat(column - 6)}${time} ▲` : `${' '.repeat(column)}▲ ${time}`;
  return [
    '       00    06    12    18',
    `План   ${plan}`,
    `Факт   ${fact}`,
    pointer,
    '█ є світло · ░ немає',
  ].join('\n');
}

function halfHoursCell(first: boolean, second: boolean): string {
  if (first && second) return '█';
  if (first) return '▌';
  return second ? '▐' : '░';
}
