# Svitlo

*Svitlo (світло) is Ukrainian for "light", and for "the power is on".*

A Telegram bot for homes with scheduled power cuts. It shows whether the power is on, when it will go off next, and makes sure the boiler heats up before that happens. Running at home in Ukraine since November 2026.

<img src="docs/live-card.png" width="360" alt="The bot's live card in Telegram, in Ukrainian: a chart of today's planned and actual power, the current status and the boiler state">

**What the card says, top to bottom**

| On the card | In English |
| --- | --- |
| ГРАФІК ДТЕК | The outage schedule published by the grid operator. Yellow is power, grey is a planned cut |
| ФАКТ | What actually happened at home so far. The red line is now |
| ЗАВТРА | Tomorrow. Here it says the schedule is not published yet |
| Світло є 15 год 39 хв | The power has been on for 15 h 39 min |
| Наступне відключення | Next cut: 16:00–20:00, in 4 h 56 min |
| Бойлер: живлення увімкнене | Boiler: powered on |
| Бойлер / Статистика / Оновити | Buttons: boiler, statistics, refresh |

## The problem

The operator publishes a schedule, but the real cuts don't always follow it. Two questions come up all the time: *is the power on at home right now?* and *will there be hot water tonight?*

## Design decisions

- **One live card, not a stream of messages.** The bot keeps a single message at the bottom of the chat and edits it in place. A new message appears only when something changes.
- **Plan and fact on the same axis.** You can see at a glance whether today is going to schedule.
- **It says when it isn't sure.** An outage is marked as planned or unplanned. If the relay only lost its internet connection, the bot says it was a false alarm and removes the record.
- **The boiler plans ahead.** If a cut falls into heating time, the bot heats earlier. If an unplanned cut interrupts heating, it catches up afterwards.
- **Everyone can look, one person can control.** Guests join with a one-time code. Only the owner can change boiler settings.

## How it works

```
Smart relay ──every minute──▶ Cloudflare Worker ──▶ Telegram
     ▲                          │         ▲
     └──── boiler schedule ─────┘         └── published outage schedule (JSON)
                                D1 database
```

When the heartbeats stop for three minutes, the power is considered off. After the power returns, the relay reports its uptime, and the bot works out the exact time it came back.

| File | What it does |
| --- | --- |
| `src/schedule.js` | Schedule maths: planned cuts, extra heating |
| `src/device.js` | Relay heartbeat, outage detection |
| `src/grid.js` | Loads the published schedule, warns ahead |
| `src/live.js` | The live card |
| `src/chart.js` | Draws the chart as a PNG without a graphics library |
| `src/commands.js` | Commands and buttons |

## Run it

You need a Cloudflare account, a Telegram bot token from @BotFather and a smart relay that can send HTTP requests.

```sh
npm install
npx wrangler d1 create svitlo   # put the id into wrangler.toml
npm run deploy
```

1. Open `/setup` on your worker's address **right after deploying** and paste the bot token. The page is open to anyone until a token is saved.
2. Send `/start` to the bot. The first person to do this becomes the owner.
3. Set your outage group with `/queue`. The region is in `src/config.js`.
4. Make the relay send this to `/hb` every minute:

```json
{ "id": "my-relay", "up": 3600, "output": true, "temp": 40.5, "rssi": -54 }
```

`up` is the uptime in seconds. The reply holds the boiler schedule in minutes from midnight (`sched`) and any manual override (`ovr`).

The chart needs a font atlas stored in the database, which is not included here. Without it the bot shows a text version of the chart.

Run the tests with `npm test`. They play through a whole evening with a power cut.

## Credits

Designed by [Yaroslav Yaremchuk](https://theyy.design), product designer. Built with AI. Schedule data comes from wattlo.poltorak.family.

MIT License
