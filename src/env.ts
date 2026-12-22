export interface Env {
  DB: D1Database;
  /** Token from @BotFather. */
  BOT_TOKEN: string;
  /** Shared with the smart relay, so nobody else can report an outage. */
  RELAY_KEY: string;
}
