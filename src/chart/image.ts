// Gets the chart to Telegram. Telegram downloads the picture from /chart.png, so drawing it runs
// in a request of its own and doesn't use up the CPU time of the job that sends the message.
import type { Env } from '../env.ts';
import { type Home, loadHome } from '../home.ts';
import { isSameSecret } from '../security.ts';
import { ensureSecret, readState, writeState } from '../storage.ts';
import type { Message } from '../telegram/api.ts';
import { DAY, dayKey, MINUTE, secondsIntoDay } from '../time.ts';
import { drawChart, isVisible } from './chart.ts';

interface Chart {
  /** Changes when the picture would look different. */
  version: string;
  /** A link, or the id of a file Telegram already has. */
  source: string;
}

export async function findChart(env: Env, home: Home): Promise<Chart | null> {
  const version = await chartVersion(home);
  const file = await readState(env, 'chartFile');
  if (file?.version === version) return { version, source: file.fileId };

  const origin = await readState(env, 'origin');
  if (!origin) return null;
  const query = new URLSearchParams({ version, secret: await ensureSecret(env, 'chartSecret') });
  return { version, source: `${origin}/chart.png?${query}` };
}

/** Keeps the file id, so the same picture can be sent to other chats without drawing it again. */
export async function rememberChart(env: Env, chart: Chart, sent: Message): Promise<void> {
  const largest = sent.photo?.at(-1);
  if (largest) {
    await writeState(env, 'chartFile', { version: chart.version, fileId: largest.file_id });
  }
}

export async function serveChart(request: Request, env: Env): Promise<Response> {
  const secret = new URL(request.url).searchParams.get('secret');
  if (!(await isSameSecret(secret, await readState(env, 'chartSecret')))) {
    return new Response('Forbidden', { status: 403 });
  }
  return new Response(await drawChart(await loadHome(env)), {
    headers: { 'content-type': 'image/png', 'cache-control': 'no-store' },
  });
}

/** The chart is redrawn every five minutes, or sooner if the plan or the facts change. */
async function chartVersion({ at, plan, outagesToday }: Home): Promise<string> {
  const facts = JSON.stringify([
    dayKey(at),
    plan?.group,
    plan?.days[dayKey(at)],
    plan?.days[dayKey(at + DAY)],
    outagesToday.filter(isVisible).map(({ start, end }) => [start, end === at ? null : end]),
    Math.floor(secondsIntoDay(at) / (5 * MINUTE)),
  ]);
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(facts));
  return Array.from(new Uint8Array(hash, 0, 8), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}
