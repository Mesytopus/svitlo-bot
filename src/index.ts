// Svitlo: a Telegram bot for homes with scheduled power cuts. Cloudflare Worker entry point.
import { serveChart } from './chart/image.ts';
import type { Env } from './env.ts';
import { handleHeartbeat } from './power/relay.ts';
import { runWatchdog } from './power/watchdog.ts';
import { runSetup, showSetup } from './setup.ts';
import { handleTelegram } from './telegram/webhook.ts';

export default {
  async fetch(request, env) {
    try {
      switch (`${request.method} ${new URL(request.url).pathname}`) {
        case 'POST /heartbeat':
          return await handleHeartbeat(request, env);
        case 'POST /telegram':
          return await handleTelegram(request, env);
        case 'GET /chart.png':
          return await serveChart(request, env);
        case 'GET /setup':
          return showSetup();
        case 'POST /setup':
          return await runSetup(request, env);
        default:
          return new Response('Not found', { status: 404 });
      }
    } catch (error) {
      console.error(error);
      return new Response('Internal error', { status: 500 });
    }
  },

  async scheduled(_controller, env) {
    await runWatchdog(env);
  },
} satisfies ExportedHandler<Env>;
