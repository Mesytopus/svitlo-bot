// Chats that receive alerts.
import type { Env } from '../env.ts';

export async function isKnownChat(env: Env, chatId: number): Promise<boolean> {
  return Boolean(await env.DB.prepare('SELECT 1 FROM chats WHERE id = ?').bind(chatId).first());
}

export async function listChats(env: Env): Promise<number[]> {
  const { results } = await env.DB.prepare('SELECT id FROM chats ORDER BY id').all<{
    id: number;
  }>();
  return results.map(({ id }) => id);
}

export async function addChat(env: Env, chatId: number): Promise<void> {
  await env.DB.prepare('INSERT OR IGNORE INTO chats (id) VALUES (?)').bind(chatId).run();
}
