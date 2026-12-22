// Statistics for today, a week or a month.
import type { Env } from '../env.ts';
import type { Home } from '../home.ts';
import { collectStatistics } from '../power/outages.ts';
import { DAY, startOfDay } from '../time.ts';
import { describeStatistics } from './messages.ts';

export async function loadStatistics(
  env: Env,
  period: string,
  { at, plan }: Home,
): Promise<string> {
  let title = 'Сьогодні';
  let from = startOfDay(at);
  if (period === 'week') [title, from] = ['За 7 днів', at - 7 * DAY];
  if (period === 'month') [title, from] = ['За 30 днів', at - 30 * DAY];
  return describeStatistics(title, await collectStatistics(env, plan, from, at));
}
