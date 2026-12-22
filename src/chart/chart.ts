// The day at a glance: the plan, what really happened, and tomorrow.
import { DEFAULT_GROUP } from '../config.ts';
import type { Home } from '../home.ts';
import { dayRuns, type Period } from '../power/plan.ts';
import {
  DAY,
  dayKey,
  formatMinutes,
  HOUR,
  localParts,
  MINUTE,
  secondsIntoDay,
  startOfDay,
} from '../time.ts';
import { Canvas, type Ink } from './canvas.ts';
import { loadGlyphPixels, measureText } from './glyphs.ts';

const WIDTH = 960;
const HEIGHT = 752;
const LEFT = 40;
const RIGHT = 920;

const CARD = '#1C1C1E';
const TRACK = '#2C2C2E';
const YELLOW = '#FFD60A';
const GREY = '#4A4A4E';
const RED = '#FF453A';

const INKS = {
  title: ['#FFFFFF', CARD],
  time: ['#E5E5EA', CARD],
  muted: ['#98989F', CARD],
  badge: ['#FFFFFF', RED],
  track: [TRACK, CARD],
  power: [YELLOW, TRACK],
  cut: [GREY, TRACK],
  now: [RED, CARD],
  legendPower: [YELLOW, CARD],
  legendCut: [GREY, CARD],
  mutedOnTrack: ['#98989F', TRACK],
} satisfies Record<string, Ink>;

type ChartCanvas = Canvas<keyof typeof INKS>;

/** Part of a bar, in hours from midnight. */
interface Segment {
  start: number;
  end: number;
  on: boolean;
}

const WEEKDAYS = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

const hourToX = (hour: number) => LEFT + ((RIGHT - LEFT) * hour) / 24;

/** Shorter cuts would be thinner than the gap between two segments. */
export const isVisible = ({ start, end }: Period) => end - start >= 5 * MINUTE;

export async function drawChart(home: Home): Promise<Uint8Array> {
  const { at, plan } = home;
  const canvas: ChartCanvas = new Canvas(WIDTH, HEIGHT, INKS, await loadGlyphPixels());
  const nowHour = secondsIntoDay(at) / HOUR;
  const today = plan?.days[dayKey(at)];
  const tomorrow = plan?.days[dayKey(at + DAY)];

  const { year, month, day } = localParts(at);
  const weekday = WEEKDAYS[new Date(Date.UTC(+year, +month - 1, +day)).getUTCDay()];
  const group = plan?.group ?? DEFAULT_GROUP;
  canvas.drawText('Сьогодні', LEFT, 64, 'title', 'title');
  canvas.drawText(
    `черга ${group} · ${weekday} ${day}.${month}`,
    RIGHT,
    62,
    'date',
    'muted',
    'right',
  );

  canvas.drawText('ГРАФІК ДТЕК', LEFT, 168, 'label', 'muted');
  const planned = today ? planSegments(today) : null;
  drawPlan(canvas, planned, 182, 246, 14);

  canvas.drawText('ФАКТ', LEFT, 352, 'label', 'muted');
  const actual = factSegments(home, nowHour);
  drawBar(canvas, actual, 366, 430, 14);

  const nowX = Math.round(hourToX(nowHour));
  canvas.fillRect(nowX - 2, 128, nowX + 2, 430, 'now');
  if (planned) drawTimes(canvas, planned, 284);
  drawTimes(
    canvas,
    actual.filter(({ start }) => start < nowHour - 0.01),
    468,
  );
  drawNowBadge(canvas, nowX);

  canvas.fillRect(LEFT, 519, RIGHT, 521, 'track');
  canvas.drawText('ЗАВТРА', LEFT, 562, 'label', 'muted');
  const next = tomorrow ? planSegments(tomorrow) : null;
  drawPlan(canvas, next, 576, 626, 12);
  if (next) drawTimes(canvas, next, 664);

  canvas.roundRect(LEFT, 708, LEFT + 24, 732, 6, 'legendPower');
  canvas.drawText('є світло', LEFT + 36, 729, 'body', 'muted');
  canvas.roundRect(LEFT + 190, 708, LEFT + 214, 732, 6, 'legendCut');
  canvas.drawText('немає', LEFT + 226, 729, 'body', 'muted');
  return canvas.toPng();
}

const planSegments = (day: string): Segment[] =>
  dayRuns(day).map(({ start, end, on }) => ({ start: start / 2, end: end / 2, on }));

/** What happened at home from midnight until now. */
function factSegments({ at, outagesToday }: Home, nowHour: number): Segment[] {
  const midnight = startOfDay(at);
  const segments: Segment[] = [];
  let covered = 0;
  for (const outage of outagesToday.filter(isVisible)) {
    const start = (outage.start - midnight) / HOUR;
    const end = Math.min((outage.end - midnight) / HOUR, nowHour);
    const last = segments.at(-1);
    // The power that came back for under two minutes doesn't count
    if (last && !last.on && start - last.end < 2 / 60) {
      last.end = end;
    } else {
      if (start > covered) segments.push({ start: covered, end: start, on: true });
      segments.push({ start, end, on: false });
    }
    covered = end;
  }
  if (nowHour > covered) segments.push({ start: covered, end: nowHour, on: true });
  return segments;
}

function drawPlan(
  canvas: ChartCanvas,
  segments: Segment[] | null,
  top: number,
  bottom: number,
  radius: number,
): void {
  if (segments) {
    drawBar(canvas, segments, top, bottom, radius);
    return;
  }
  canvas.roundRect(LEFT, top, RIGHT, bottom, 12, 'track');
  const baseline = Math.round((top + bottom) / 2) + 9;
  const center = (LEFT + RIGHT) / 2;
  canvas.drawText('графік ще не опубліковано', center, baseline, 'body', 'mutedOnTrack', 'center');
}

function drawBar(
  canvas: ChartCanvas,
  segments: Segment[],
  top: number,
  bottom: number,
  radius: number,
): void {
  canvas.roundRect(LEFT, top, RIGHT, bottom, radius, 'track');
  for (const { start, end, on } of segments) {
    const left = hourToX(start) + 3;
    const right = Math.max(hourToX(end) - 3, hourToX(start) + 9);
    canvas.roundRect(left, top, right, bottom, radius - 2, on ? 'power' : 'cut');
  }
}

/** The time of every change under a bar. Labels that would touch go one line down. */
function drawTimes(canvas: ChartCanvas, segments: Segment[], baseline: number): void {
  let lastRight = Number.NEGATIVE_INFINITY;
  for (const { start } of segments.slice(1)) {
    const label = formatMinutes(Math.floor(start * 60 + 1e-6));
    const half = measureText(label, 'time') / 2;
    const center = clamp(hourToX(start), LEFT + half, RIGHT - half);
    const isTight = center - half < lastRight + 12;
    const y = isTight ? baseline + 34 : baseline;
    canvas.clearRect(center - half - 6, y - 30, center + half + 6, y + 8);
    canvas.drawText(label, center, y, 'time', 'time', 'center');
    if (!isTight) lastRight = center + half;
  }
}

function drawNowBadge(canvas: ChartCanvas, nowX: number): void {
  const width = measureText('зараз', 'badge') + 32;
  const center = clamp(nowX, LEFT + width / 2, RIGHT - width / 2);
  const left = center - width / 2;
  canvas.roundRect(left, 92, left + width, 128, 18, 'now');
  canvas.drawText('зараз', left + 16, 119, 'badge', 'badge');
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
