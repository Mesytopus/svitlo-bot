// Defaults. Change these for your own home.

export const TZ = 'Europe/Kyiv';

// Seconds without a heartbeat before the power counts as off
export const OFFLINE_AFTER = 180;

export const DEFAULT_CFG = {
  sched: [
    [23 * 60, 7 * 60],
    [16 * 60, 18 * 60],
  ],
  ovr: null,
};

// Published outage schedule for the region, as JSON
export const GPV_URL = 'https://wattlo.poltorak.family/v1/regions/kyivska-oblast.json';

// Outage group ("черга"); the owner can change it with /queue
export const DEFAULT_QUEUE = '1.1';
