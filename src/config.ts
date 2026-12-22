// Defaults for one home. Change them for yours.

export const TIME_ZONE = 'Europe/Kyiv';

/** Seconds without a heartbeat before the power counts as off. */
export const OFFLINE_AFTER = 180;

/** When the boiler heats, in minutes from midnight: 23:00–07:00 and 16:00–18:00. */
export const DEFAULT_SCHEDULE: [start: number, end: number][] = [
  [23 * 60, 7 * 60],
  [16 * 60, 18 * 60],
];

/** The operator's outage schedule for the region, as JSON. */
export const PLAN_URL = 'https://wattlo.poltorak.family/v1/regions/kyivska-oblast.json';

/** Outage group ("черга"). The owner can change it with /queue. */
export const DEFAULT_GROUP = '1.1';
