import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
const path = process.env.DATABASE_PATH || './data/navaro.sqlite';
mkdirSync(dirname(path), { recursive: true });
export const db = new Database(path);
export function initializeDatabase() {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`CREATE TABLE IF NOT EXISTS guilds (guild_id TEXT PRIMARY KEY, name TEXT NOT NULL, joined_at TEXT NOT NULL, locked INTEGER NOT NULL DEFAULT 0, modules TEXT NOT NULL DEFAULT '[]', settings TEXT NOT NULL DEFAULT '{}');
  CREATE TABLE IF NOT EXISTS module_settings (guild_id TEXT NOT NULL, module_id TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, settings TEXT NOT NULL DEFAULT '{}', PRIMARY KEY (guild_id,module_id));
  CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, channel_id TEXT NOT NULL UNIQUE, reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','closed')), created_at TEXT NOT NULL, closed_at TEXT);
  CREATE INDEX IF NOT EXISTS idx_tickets_guild_user_status ON tickets(guild_id,user_id,status);`);
}
export function getGuild(guildId) { return db.prepare('SELECT * FROM guilds WHERE guild_id=?').get(guildId); }
export function upsertGuild(guildId, name) { db.prepare('INSERT INTO guilds(guild_id,name,joined_at) VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET name=excluded.name').run(guildId,name,new Date().toISOString()); }
