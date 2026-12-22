// Svitlo: a Telegram bot for homes with scheduled power cuts. Cloudflare Worker entry point.
import { chartRoute } from './chart.js';
import { telegram } from './commands.js';
import { ensureTables } from './db.js';
import { heartbeat } from './device.js';
import { watchdog } from './grid.js';
import { setup } from './setup.js';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      await ensureTables(env);
      if (url.pathname === '/hb' && req.method === 'POST') return await heartbeat(req, env);
      if (url.pathname === '/tg' && req.method === 'POST') return await telegram(req, env);
      if (url.pathname === '/chart.png') return await chartRoute(env, url);
      if (url.pathname === '/setup') return await setup(req, env, url);
      return new Response('svitlo-bot ok');
    } catch (e) {
      return new Response('error: ' + e.message, { status: 500 });
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        await ensureTables(env);
        await watchdog(env);
      })(),
    );
  },
};
