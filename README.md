# Svitlo

[![CI](https://github.com/Mesytopus/svitlo-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/Mesytopus/svitlo-bot/actions/workflows/ci.yml)

_Svitlo (світло) is Ukrainian for "light", and for "the power is on"._

A Telegram bot for homes with scheduled power cuts. It shows whether the power is on and when it will go off next, and it can heat the boiler before that happens.

The first version has been running at home in Ukraine since November 2026. This is the same bot with the code cleaned up for sharing.

<img src="docs/live-card.png" width="360" alt="The bot's live card in Telegram, in Ukrainian: a chart of today's planned and actual power, the current status and the boiler state">

**What the card says, top to bottom**

| On the card                   | In English                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| ГРАФІК ДТЕК                   | The outage schedule published by the grid operator. Yellow is power, grey is a planned cut |
| ФАКТ                          | What actually happened at home so far. The red line is now                                 |
| ЗАВТРА                        | Tomorrow. Here it says the schedule is not published yet                                   |
| Світло є 15 год 39 хв         | The power has been on for 15 h 39 min                                                      |
| Наступне відключення          | Next cut: 16:00–20:00, in 4 h 56 min                                                       |
| Бойлер: живлення увімкнене    | Boiler: powered on                                                                         |
| Бойлер / Статистика / Оновити | Buttons: boiler, statistics, refresh                                                       |

## The problem

The operator publishes a schedule, but the real cuts don't always follow it. Two questions come up all the time: _is the power on at home right now?_ and _will there be hot water tonight?_

## Design decisions

- **One live card, not a stream of messages.** The bot keeps a single message at the bottom of the chat and edits it in place. A new one replaces it only when there is news.
- **Plan and fact on the same axis.** You can see at a glance whether today is going to schedule.
- **It corrects itself.** An outage is marked as planned or unplanned. If the relay only lost its internet connection, the bot says it was a false alarm and removes the record.
- **The boiler plans ahead.** If a cut falls into heating time, the bot heats earlier. If an unplanned cut interrupts heating, it catches up afterwards.
- **Everyone can look, one person can control.** Guests join with a one-time code. Only the owner can change boiler settings.

## How it works

```mermaid
flowchart LR
  relay[Smart relay] -- heartbeat --> worker[Cloudflare Worker]
  plan[Outage schedule] -- JSON --> worker
  worker --> card[Live card in Telegram]
  worker --> db[(D1 database)]
```

The relay sits on the boiler and has no battery, so its heartbeat works as a power sensor. It comes every minute, and the worker answers with the boiler schedule. When it stops for three minutes, the power is considered off. After the power returns, the relay reports its uptime, and the bot works out the exact time it came back.

| Where                            | What it does                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| [`src/power`](src/power)         | The published plan, the relay heartbeat, the watchdog that runs every minute, outage records |
| [`src/boiler.ts`](src/boiler.ts) | When to heat: the daily schedule adjusted around power cuts                                  |
| [`src/telegram`](src/telegram)   | The live card, commands, buttons and all the texts                                           |
| [`src/chart`](src/chart)         | Draws the chart as a PNG, pixel by pixel, without a graphics library                         |
| [`src/setup.ts`](src/setup.ts)   | The page that connects the bot                                                               |
| [`test`](test)                   | Plays through whole evenings with power cuts, with a fake Telegram and a fake clock          |

## Run it

You need Node.js 22.18 or newer, a Cloudflare account, a bot token from [@BotFather](https://t.me/BotFather) and a smart relay that can send HTTP requests. The interface is in Ukrainian.

1. Create the database and put its id into `wrangler.jsonc`:

   ```sh
   npm install
   npx wrangler d1 create svitlo
   npm run db:migrate
   ```

2. Deploy and add two secrets, the bot token and any long random string for the relay:

   ```sh
   npm run deploy
   npx wrangler secret put BOT_TOKEN
   npx wrangler secret put RELAY_KEY
   ```

3. Open `/setup` on your worker's address and confirm the bot token. You get a personal link to the bot, and it makes you the owner.
4. Choose your outage group with `/queue`. The region, time zone and default heating hours are in [`src/config.ts`](src/config.ts).
5. Make the relay send this to `/heartbeat` every minute:

   ```json
   { "key": "your RELAY_KEY", "uptime": 3600, "output": true, "temperature": 40.5, "rssi": -54 }
   ```

   `uptime` is in seconds. The answer tells the relay when to heat. `schedule` is in minutes from midnight, and `override` is set while someone has switched the boiler by hand:

   ```json
   { "schedule": [[1380, 420], [840, 1080]], "override": { "on": true, "until": 1798000000 } }
   ```

## Development

```sh
npm run check   # linter, types and tests
npm run format  # fix formatting
npm run dev     # run locally, with secrets from .dev.vars (see .dev.vars.example)
```

## Credits

Designed by [Yaroslav Yaremchuk](https://theyy.design), product designer. Built with AI. Outage schedules come from [wattlo.poltorak.family](https://wattlo.poltorak.family). The chart is set in [Inter](https://rsms.me/inter), licensed under the SIL Open Font License 1.1.

[MIT License](LICENSE)
