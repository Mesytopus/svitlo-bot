-- Bot state: settings, relay status, the loaded outage plan, live cards.
CREATE TABLE state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL -- JSON
);

-- Power cuts seen at home. ended_at is NULL while the power is still off.
CREATE TABLE outages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);

-- How long the boiler relay was on, per local day.
CREATE TABLE boiler_usage (
  day TEXT PRIMARY KEY, -- YYYY-MM-DD
  seconds INTEGER NOT NULL DEFAULT 0
);

-- Telegram chats that receive alerts.
CREATE TABLE chats (
  id INTEGER PRIMARY KEY
);
