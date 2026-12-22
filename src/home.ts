// Everything the bot needs to describe the home at one moment.
import type { BoilerSettings } from './boiler.ts';
import type { Env } from './env.ts';
import { listOutages, type Outage } from './power/outages.ts';
import type { OutagePlan } from './power/plan.ts';
import { type RelayStatus, readBoiler, readState } from './storage.ts';
import { now, startOfDay } from './time.ts';

export interface Home {
  at: number;
  boiler: BoilerSettings;
  /** Null until the relay sends its first heartbeat. */
  relay: RelayStatus | null;
  plan: OutagePlan | null;
  outagesToday: Outage[];
}

export async function loadHome(env: Env): Promise<Home> {
  const at = now();
  const [boiler, relay, plan, outagesToday] = await Promise.all([
    readBoiler(env),
    readState(env, 'relay'),
    readState(env, 'plan'),
    listOutages(env, startOfDay(at), at),
  ]);
  return { at, boiler, relay, plan, outagesToday };
}
